import { assert, test } from 'orca/testing'
import { guidesOf, newNotes, parseNotes, putGuide, threadsOf, writeNotes } from './notes'
import type { Thread } from './shared'

const thread = (over: Partial<Thread> = {}): Thread => ({
  id: 't_1', quote: '第一行\n第二行 --> <!-- x', prefix: 'a--b', suffix: '>', chapter: '第三章', chapterIndex: 2, line: 9,
  createdAt: '2026-12-24T00:00:00.000Z', insight: '',
  turns: [{ id: 'q_1', by: 'me', role: 'discuss', status: 'sent', at: '2026-12-24T00:00:00.000Z', text: '我的想法' }], ...over
})
const roundTrip = (t: Thread) => threadsOf(parseNotes(writeNotes([...newNotes('书.md', 'zh'), { kind: 'thread', thread: t }])))

test('a discussion reads back exactly as written', () => {
  const t = thread({ insight: '**先**写证据\n\n再加仓' })
  assert.deepEqual(roundTrip(t), [t])
})
test('text that looks like a marker or a label stays text', () => {
  const t = thread()
  t.turns[0]!.text = '**粗体开头**\n<!-- md-reader:end -->\n\\<!-- md-reader:turn {} -->\n结尾'
  assert.deepEqual(roundTrip(t), [t])
})
test('what a person writes around discussions is kept, and rewriting is stable', () => {
  const once = writeNotes([...newNotes('书.md', 'zh'), { kind: 'thread', thread: thread() }, { kind: 'raw', text: '\n我手写的一段\n' }])
  assert.ok(once.includes('我手写的一段'))
  assert.equal(writeNotes(parseNotes(once)), once)
})
test('a damaged marker is not lost', () => {
  const broken = '<!-- md-reader:thread {oops} -->\n正文\n'
  assert.equal(writeNotes(parseNotes(broken)), broken)
})

test('notes from before the roles were renamed read with the new names and stay Chinese', () => {
  const old = writeNotes([{ kind: 'raw', text: '# 书 · 阅读笔记\n' }, { kind: 'thread', thread: thread() }])
    .replace('"role":"discuss"', '"role":"discussion"')
  assert.ok(old.includes('"role":"discussion"'))
  assert.equal(threadsOf(parseNotes(old))[0]!.turns[0]!.role, 'discuss')
  assert.ok(writeNotes(parseNotes(old)).includes('**我 · discuss'))
})
test('English notes keep English labels', () => {
  const text = writeNotes([...newNotes('book.md', 'en'), { kind: 'thread', thread: thread({ insight: 'x' }) }])
  assert.ok(text.includes('★ My takeaway') && text.includes('**Me · discuss'))
  assert.equal(writeNotes(parseNotes(text)), text)
})

test('guides read back as written, one per focus, above the discussions', () => {
  const guide = (focus: string, text: string) => ({ id: 'g_1', focus, hash: 'h', at: '2026-12-26T00:00:00.000Z', text })
  const file = [...newNotes('书.md', 'zh'), { kind: 'thread' as const, thread: thread() }]
  putGuide(file, guide('', '旧'))
  putGuide(file, guide('恢复 --> x', '### 一句话\n**粗体**\n<!-- md-reader:end -->\n- 观点\n  > 引文'))
  putGuide(file, guide('', '**新**'))
  const text = writeNotes(file)
  const back = parseNotes(text)
  assert.deepEqual(guidesOf(back), guidesOf(file))
  assert.deepEqual(guidesOf(back).map((g) => g.focus), ['', '恢复 --> x'])
  assert.deepEqual(threadsOf(back), [thread()])
  assert.equal(writeNotes(back), text)
  assert.ok(text.indexOf('md-reader:guide') < text.indexOf('md-reader:thread'))
})
