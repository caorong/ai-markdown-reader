import { access, mkdir, mkdtemp, readdir, readFile, realpath, symlink, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { assert, mockHost, mountWorker, test } from 'orca/testing'
import { fingerprint, type NotesView } from './shared'
import * as main from './worker'

const BOOK = '# 甲\n下跌时敢于加仓\n# 乙\n内容\n'
const anchor = { quote: '下跌时敢于加仓', prefix: '', suffix: '', chapter: '甲', chapterIndex: 0, line: 2 }

async function setup() {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'md-reader-')))
  await mkdir(join(root, 'books'))
  const doc = join(root, 'books', '书.md')
  await writeFile(doc, '﻿' + BOOK.replace(/\n/g, '\r\n'))
  await writeFile(join(root, '别的.md'), '# 别的')
  const host = mockHost()
  host.respond('workspace.readContext', { workspaceId: 'w1', branch: 'main', displayName: 'w', terminals: [] })
  host.respond('workspace.list', { workspaces: [{ id: 'w1', kind: 'folder', name: 'w', path: root, branch: null, hostId: null }], truncated: false })
  host.respond('agents.list', { agents: [] })
  host.respond('agent.launch', { terminalId: 'term1' })
  host.respond('terminal.sendText', { accepted: true })
  const worker = await mountWorker(main, { host })
  const call = <T,>(name: string, input: unknown) => worker.request(name as never, input as never) as Promise<T>
  const found = await call<{ matches: string[] }>('identify', { print: fingerprint(BOOK), known: null })
  return { root, doc, host, call, found }
}
const agent = (state: string) => ({ agents: [{ terminalId: 'term1', title: 'c', agent: 'claude', state, stateStartedAt: 0 }] })

test('finds the file by content despite a BOM and CRLF', async () => {
  const { doc, found } = await setup()
  assert.deepEqual(found.matches, [doc])
})

test('sends a question, then archives the answer beside the document', async () => {
  const { root, doc, host, call } = await setup()
  const { turnId } = await call<{ turnId: string }>('thread.create', { doc, anchor, role: 'discuss', text: '不太认同', lang: 'zh' })
  await call('send', { doc, turnIds: [turnId], target: { kind: 'new', agent: 'claude' }, lang: 'zh' })

  const prompt = (host.callsOf('agent.launch')[0] as { prompt: string }).prompt
  assert.ok(!prompt.includes('\n') && !prompt.includes('加仓'))
  const requests = join(root, '.md-reader', 'requests')
  const request = await readFile(join(requests, (await readdir(requests))[0]!), 'utf8')
  assert.ok(request.includes('不太认同') && request.includes('> 下跌时敢于加仓') && request.includes('一次只追问一个问题'))

  const reply = request.split('\n').find((l) => l.includes('/replies/'))!
  await writeFile(reply, '你上次为什么加仓？')
  await utimes(reply, new Date(0), new Date(0))
  const view = await call<NotesView>('notes', { doc })
  assert.deepEqual(view.pending, [])
  assert.deepEqual(view.threads[0]!.turns.map((t) => [t.by, t.text]), [['me', '不太认同'], ['agent', '你上次为什么加仓？']])
  assert.ok((await readFile(join(root, 'books', '书.notes.md'), 'utf8')).includes('你上次为什么加仓？'))
  assert.equal((await readFile(doc, 'utf8')).length, BOOK.replace(/\n/g, '\r\n').length + 1)
})

test('never types into a terminal whose agent has gone or is asking for permission', async () => {
  const { doc, host, call } = await setup()
  const { turnId } = await call<{ turnId: string }>('thread.create', { doc, anchor, role: 'ask', text: '？', lang: 'en' })
  const send = () => call('send', { doc, turnIds: [turnId], target: { kind: 'existing', terminalId: 'term1' }, lang: 'en' })
  await assert.rejects(send())
  host.respond('agents.list', agent('blocked'))
  await assert.rejects(send())
  assert.equal(host.callsOf('terminal.sendText').length, 0)
  host.respond('agents.list', agent('done'))
  await send()
  assert.equal(host.callsOf('terminal.sendText').length, 1)
})

test('a document cannot read files outside its workspace', async () => {
  const { root, doc, call } = await setup()
  const outside = await mkdtemp(join(tmpdir(), 'outside-'))
  await writeFile(join(outside, 'a.png'), 'x')
  await symlink(join(outside, 'a.png'), join(root, 'books', 'link.png'))
  await writeFile(join(root, 'books', 'ok.png'), 'ok')
  for (const src of [join(outside, 'a.png'), 'link.png', '书.md']) await assert.rejects(call('image', { doc, src, offset: 0 }))
  assert.equal((await call<{ data: string }>('image', { doc, src: 'ok.png', offset: 0 })).data, 'b2s=')
})

test('identical copies: skips backups, asks when unsure, and remembers the pick', async () => {
  const { root, doc, call } = await setup()
  const identify = async () => (await call<{ matches: string[] }>('identify', { print: fingerprint(BOOK), known: null })).matches
  await mkdir(join(root, '_backups', 'x'), { recursive: true })
  await writeFile(join(root, '_backups', 'x', '书.md'), BOOK)
  assert.deepEqual(await identify(), [doc])
  const twin = join(root, '另一本.md')
  await writeFile(twin, BOOK)
  assert.deepEqual((await identify()).sort(), [doc, twin].sort())
  await call('pick', { doc: twin })
  assert.deepEqual(await identify(), [twin])
})

test('an archived reply stays for a while, is archived once, and old ones are removed', async () => {
  const { root, doc, call } = await setup()
  const send = async () => {
    const { turnId } = await call<{ turnId: string }>('thread.create', { doc, anchor, role: 'ask', text: '？', lang: 'zh' })
    await call('send', { doc, turnIds: [turnId], target: { kind: 'new', agent: 'claude' }, lang: 'zh' })
  }
  await send()
  const requests = join(root, '.md-reader', 'requests')
  const request = await readFile(join(requests, (await readdir(requests))[0]!), 'utf8')
  const reply = request.split('\n').find((l) => l.includes('/replies/'))!
  await writeFile(reply, '答')
  const recent = new Date(Date.now() - 60_000)
  await utimes(reply, recent, recent)
  await call('notes', { doc })
  assert.equal((await call<NotesView>('notes', { doc })).threads[0]!.turns.length, 2)
  await access(reply)
  await utimes(reply, new Date(0), new Date(0))
  await send()
  await assert.rejects(access(reply))
})

test('a guide is made once per focus, kept in the notes, and made again only when asked or outdated', async () => {
  const { root, doc, host, call } = await setup()
  const make = (focus: string, again = false) => call<{ started: boolean }>('guide.make', { doc, focus, chapters: [{ title: '甲', line: 1 }, { title: '乙', line: 3 }], target: { kind: 'new', agent: 'claude' }, lang: 'zh', again })
  const requests = join(root, '.md-reader', 'requests')
  const launches = () => host.callsOf('agent.launch').length
  host.respond('agents.list', agent('working'))

  // Two presses at once start one agent.
  assert.deepEqual((await Promise.all([make(' 风险  控制 '), make('风险 控制')])).map((r) => r.started), [true, false])
  assert.equal(launches(), 1)
  assert.ok(!(host.callsOf('agent.launch')[0] as { prompt: string }).prompt.includes('风险'))
  const request = await readFile(join(requests, (await readdir(requests))[0]!), 'utf8')
  assert.ok(request.includes('风险 控制') && request.includes('#ch-2 (L3) 乙') && request.includes(doc))
  assert.equal((await call<NotesView>('notes', { doc })).pending[0]!.focus, '风险 控制')

  const reply = request.split('\n').find((l) => l.includes('/replies/'))!
  await writeFile(reply, '### 一句话\n讲加仓')
  await utimes(reply, new Date(0), new Date(0))
  const view = await call<NotesView>('notes', { doc })
  assert.deepEqual(view.pending, [])
  assert.deepEqual(view.guides.map((g) => [g.focus, g.hash, g.text]), [['风险 控制', fingerprint(BOOK).hash, '### 一句话\n讲加仓']])
  assert.ok((await readFile(join(root, 'books', '书.notes.md'), 'utf8')).includes('阅读笔记'))

  assert.equal((await make('风险 控制')).started, false)
  assert.equal(launches(), 1)
  assert.equal((await make('')).started, true)
  assert.equal((await make('风险 控制', true)).started, true)
  await call('guide.delete', { doc, focus: '风险 控制' })
  await writeFile(doc, BOOK + '新增')
  assert.equal((await make('风险 控制')).started, true)
  assert.equal(launches(), 4)
})

test('a guide of an older version of the document is kept but not taken as current', async () => {
  const { root, doc, call } = await setup()
  const make = () => call<{ started: boolean }>('guide.make', { doc, focus: '', chapters: [], target: { kind: 'new', agent: 'claude' }, lang: 'en', again: false })
  await make()
  const requests = join(root, '.md-reader', 'requests')
  const reply = (await readFile(join(requests, (await readdir(requests))[0]!), 'utf8')).split('\n').find((l) => l.includes('/replies/'))!
  await writeFile(reply, 'old')
  await utimes(reply, new Date(0), new Date(0))
  await call('notes', { doc })
  assert.equal((await make()).started, false)
  await writeFile(doc, BOOK + '新增')
  assert.equal((await make()).started, true)
  assert.equal((await call<NotesView>('notes', { doc })).guides[0]!.text, 'old')
})
