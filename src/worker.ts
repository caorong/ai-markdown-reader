import { mkdir, open, readdir, readFile, realpath, rename, rm, stat, writeFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { basename, dirname, extname, join, relative, resolve, sep } from 'node:path'
import type { OrcaWorkerApi } from 'orca/worker'
import { guidesOf, newNotes, parseNotes, putGuide, threadsOf, writeNotes, type NotesFile } from './notes'
import { loadRoles, ROLES_DIR, type Role } from './roles'
import { cleanFocus, fingerprint, GUIDE, roleName, type AgentInfo, type Anchor, type Fingerprint, type NotesView, type Pending, type Target, type Thread, type Turn } from './shared'
import { STRINGS, type ErrorKey, type Lang } from './strings'

type Doc = { path: string; workspaceId: string; root: string }
/** A question an agent has not answered yet. Kept in storage: the worker may stop meanwhile.
 *  With `guide` it is a guide being made, and `turnId` is that guide's id. */
type Job = { turnId: string; docPath: string; terminalId: string; replyPath: string; sentAt: number; guide?: { focus: string; hash: string; lang: Lang } }

const SKIP = new Set(['node_modules', '.git', '.orca', '.md-reader', '.venv', 'venv', '__pycache__', 'dist', 'build'])
const MAX_FILES = 20_000
const IMAGE_TYPES: Record<string, string> = {
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp'
}
const IMAGE_CHUNK = 600_000

/** The editor turns the key into a sentence in the person's language. */
const fail = (code: string, key: ErrorKey): Error => Object.assign(new Error(`md-reader:${key}`), { code })
const inside = (root: string, path: string): boolean => path === root || path.startsWith(root + sep)
const id = (kind: string): string => `${kind}_${randomUUID().slice(0, 8)}`
export const notesPathOf = (docPath: string): string => docPath.replace(/\.(md|markdown)$/i, '') + '.notes.md'

/** Requests and replies stay a while, as the agent's terminal still shows their paths. */
const KEEP_MS = 7 * 24 * 60 * 60 * 1000
async function removeOld(dir: string): Promise<void> {
  for (const name of await readdir(dir).catch(() => [])) {
    const path = join(dir, name)
    const info = await stat(path).catch(() => null)
    if (info?.isFile() && /^(req|r)_\w+\.md$/.test(name) && Date.now() - info.mtimeMs > KEEP_MS) await rm(path, { force: true })
  }
}

async function writeAtomic(path: string, text: string): Promise<void> {
  const temp = `${path}.${randomUUID().slice(0, 8)}.tmp`
  await writeFile(temp, text)
  await rename(temp, path)
}

/** Orca never tells an editor its file's path, so find the file whose content matches. */
export async function findByContent(root: string, print: Fingerprint): Promise<string[]> {
  const matches: string[] = []
  const queue = [root]
  let seen = 0
  while (queue.length && seen < MAX_FILES) {
    const dir = queue.shift()!
    for (const entry of await readdir(dir, { withFileTypes: true }).catch(() => [])) {
      if (++seen > MAX_FILES) break
      const path = join(dir, entry.name)
      if (entry.isDirectory()) {
        if (!SKIP.has(entry.name)) queue.push(path)
      } else if (entry.isFile() && /\.(md|markdown)$/i.test(entry.name) && (await matches_(path, print))) {
        matches.push(path)
      }
    }
  }
  return matches
}

const COPY_DIR = /^[._]*(backups?|bak|cache|caches|archive|trash|te?mp)$/i
/** With identical files, prefer the one already picked, then the one that has notes, then the
 *  only one outside a backup or cache folder. More than one left means the person must say. */
export async function preferOriginal(root: string, found: string[], picked: string[]): Promise<string[]> {
  const chosen = found.filter((p) => picked.includes(p))
  if (chosen.length === 1) return chosen
  const noted: string[] = []
  for (const p of found) if (await stat(notesPathOf(p)).catch(() => null)) noted.push(p)
  if (noted.length === 1) return noted
  const originals = found.filter((p) => !relative(root, dirname(p)).split(sep).some((part) => COPY_DIR.test(part)))
  return originals.length ? originals : found
}

async function matches_(path: string, print: Fingerprint): Promise<boolean> {
  const info = await stat(path).catch(() => null)
  // A BOM adds 3 bytes and CRLF one per line; anything outside that range cannot match.
  if (!info?.isFile() || info.size < print.bytes || info.size > print.bytes + print.lines + 3) return false
  return fingerprint(await readFile(path, 'utf8')).hash === print.hash
}

type Item = { thread: Thread; turn: Turn; role: Role; replyPath: string }
export function buildRequest(docPath: string, items: Item[], lang: Lang): string {
  const words = STRINGS[lang].prompt
  const parts = [words.title, '', words.reading(docPath), words.material, '']
  items.forEach(({ thread, turn, role, replyPath }, index) => {
    parts.push(
      words.item(index + 1, items.length), '',
      words.role(role.name), '', role.prompt, '',
      words.quote(thread.chapter, thread.line), '', ...thread.quote.split('\n').map((l) => `> ${l}`), ''
    )
    const earlier = thread.turns.slice(0, thread.turns.indexOf(turn)).filter((t) => t.status !== 'draft')
    if (earlier.length) {
      parts.push(words.earlier, '')
      for (const t of earlier) parts.push(`**${t.by === 'me' ? STRINGS[lang].notes.me : `AI (${t.role})`}:** ${t.text}`, '')
    }
    parts.push(words.now, '', turn.text, '', words.replyTo, '', replyPath, '')
  })
  parts.push('---', '', ...words.rules, '')
  return parts.join('\n')
}

export function buildGuideRequest(docPath: string, chapters: { title: string; line: number }[], focus: string, replyPath: string, lang: Lang): string {
  const words = STRINGS[lang].prompt
  return [
    words.guide.title, '', words.reading(docPath), words.guide.material, '',
    ...(focus ? [words.guide.focus, '', focus, ''] : []),
    words.guide.chapters, '', ...chapters.map((c, i) => `- #ch-${i + 1} (L${c.line}) ${c.title}`), '',
    words.guide.body(!!focus), '',
    words.guide.replyTo, '', replyPath, '',
    '---', '', ...words.guide.rules, ''
  ].join('\n')
}

export default function activate(orca: OrcaWorkerApi) {
  const locks = new Map<string, Promise<unknown>>()
  /** One read-change-write at a time per key, so two answers cannot overwrite each other. */
  function locked<T>(key: string, run: () => Promise<T>): Promise<T> {
    const next = (locks.get(key) ?? Promise.resolve()).then(run, run)
    locks.set(key, next.catch(() => undefined))
    return next
  }
  const read = async <T,>(key: string, fallback: T): Promise<T> => ((await orca.storage.get(key)) as T | null | undefined) ?? fallback
  const save = (key: string, value: unknown) => orca.storage.set(key, value as never)
  const changeStored = <T,>(key: string, fallback: T, change: (value: T) => T) =>
    locked(`storage:${key}`, async () => save(key, change(await read(key, fallback))))

  const getJobs = () => read<Job[]>('jobs', [])

  async function docOf(path: unknown): Promise<Doc> {
    const doc = typeof path === 'string' ? (await read<Record<string, Doc>>('docs', {}))[path] : undefined
    if (!doc) throw fail('invalid_params', 'unknownDocument')
    return doc
  }

  async function loadNotes(docPath: string, lang: Lang = 'en'): Promise<NotesFile> {
    try {
      return parseNotes(await readFile(notesPathOf(docPath), 'utf8'))
    } catch (error) {
      if ((error as { code?: string }).code === 'ENOENT') return newNotes(basename(docPath), lang)
      throw error
    }
  }
  function changeNotes<T>(docPath: string, change: (file: NotesFile) => T, lang?: Lang): Promise<T> {
    return locked(docPath, async () => {
      const file = await loadNotes(docPath, lang)
      const result = change(file)
      await writeAtomic(notesPathOf(docPath), writeNotes(file))
      return result
    })
  }
  function threadIn(file: NotesFile, threadId: string): Thread {
    const thread = threadsOf(file).find((t) => t.id === threadId)
    if (!thread) throw fail('invalid_params', 'threadGone')
    return thread
  }

  /** Moves finished answers from the agent's reply files into the notes. */
  const collect = () =>
    locked('collect', async () => {
      const finished = new Set<string>()
      for (const job of await getJobs()) {
        const answer = (await readFile(job.replyPath, 'utf8').catch(() => '')).trim()
        if (!answer) continue
        // A file still being written keeps changing; take it on a later pass.
        const info = await stat(job.replyPath).catch(() => null)
        if (!info || Date.now() - info.mtimeMs < 700) continue
        await changeNotes(job.docPath, (file) => {
          if (job.guide) return putGuide(file, { id: job.turnId, focus: job.guide.focus, hash: job.guide.hash, at: new Date().toISOString(), text: answer })
          const thread = threadsOf(file).find((t) => t.turns.some((x) => x.id === job.turnId))
          const index = thread?.turns.findIndex((x) => x.id === job.turnId) ?? -1
          if (!thread || index < 0) return
          const asked = thread.turns[index]!
          if (asked.status === 'done') return
          asked.status = 'done'
          thread.turns.splice(index + 1, 0, { id: id('a'), by: 'agent', role: asked.role, at: new Date().toISOString(), text: answer })
        }, job.guide?.lang)
        finished.add(job.turnId)
      }
      if (finished.size) await changeStored<Job[]>('jobs', [], (jobs) => jobs.filter((j) => !finished.has(j.turnId)))
      return finished.size
    })

  async function agentsIn(workspaceId: string) {
    return (await orca.host.call('agents.list', { workspaceId }).catch(() => ({ agents: [] }))).agents
  }

  async function view(doc: Doc): Promise<NotesView> {
    await collect()
    const jobs = (await getJobs()).filter((j) => j.docPath === doc.path)
    const agents = jobs.length ? await agentsIn(doc.workspaceId) : []
    const pending: Pending[] = jobs.map((job) => {
      const agent = agents.find((a) => a.terminalId === job.terminalId)
      const waited = Date.now() - job.sentAt
      const ended = agent?.state === 'done' && agent.stateStartedAt > job.sentAt && Date.now() - agent.stateStartedAt > 5_000
      return { turnId: job.turnId, terminalId: job.terminalId, state: agent?.state ?? 'unknown', stalled: ended || (!agent && waited > 60_000), ...(job.guide ? { focus: job.guide.focus } : {}) }
    })
    const file = await loadNotes(doc.path)
    return { threads: threadsOf(file), guides: guidesOf(file), pending, notesPath: notesPathOf(doc.path) }
  }

  orca.events.on('agent.status.changed', async () => {
    // Archive answers even when the reader tab is closed.
    if ((await getJobs()).length && (await collect())) orca.panels.post('notes.changed', null)
  })

  orca.panels.handle('identify', async (input) => {
    const { print, known } = input as { print: Fingerprint; known: string | null }
    const docs = await read<Record<string, Doc>>('docs', {})
    const remember = async (doc: Doc) => {
      await changeStored<Record<string, Doc>>('docs', {}, (all) => ({ ...all, [doc.path]: doc }))
      return { matches: [doc.path], root: doc.root }
    }
    if (known && docs[known] && (await matches_(known, print))) return { matches: [known], root: docs[known]!.root }

    const focused = await orca.host.call('workspace.readContext')
    const { workspaces } = await orca.host.call('workspace.list')
    const local = workspaces.filter((w) => w.hostId === null || w.hostId === 'local')
    local.sort((a, b) => Number(b.id === focused?.workspaceId) - Number(a.id === focused?.workspaceId))
    for (const w of local) {
      const root = await realpath(w.path).catch(() => null)
      if (!root) continue
      const found = await preferOriginal(root, await findByContent(root, print), await read<string[]>('picked', []))
      if (found.length === 1) return remember({ path: found[0]!, workspaceId: w.id, root })
      if (found.length > 1) {
        const added = Object.fromEntries(found.map((path) => [path, { path, workspaceId: w.id, root }]))
        await changeStored<Record<string, Doc>>('docs', {}, (all) => ({ ...all, ...added }))
        return { matches: found, root }
      }
    }
    return { matches: [], root: null }
  })

  orca.panels.handle('pick', async (input) => {
    const { path } = await docOf((input as { doc: string }).doc)
    await changeStored<string[]>('picked', [], (all) => [...new Set([...all, path])])
    return null
  })

  orca.panels.handle('notes', async (input) => view(await docOf((input as { doc: string }).doc)))

  orca.panels.handle('thread.create', async (input) => {
    const { doc: path, anchor, role, text, lang } = input as { doc: string; anchor: Anchor; role: string; text: string; lang: Lang }
    const doc = await docOf(path)
    const at = new Date().toISOString()
    const turn: Turn = { id: id('q'), by: 'me', role, status: 'draft', at, text }
    const { quote, prefix, suffix, chapter, chapterIndex, line } = anchor
    const thread: Thread = { id: id('t'), quote, prefix, suffix, chapter, chapterIndex, line, createdAt: at, insight: '', turns: [turn] }
    await changeNotes(doc.path, (file) => void file.push({ kind: 'thread', thread }), lang)
    return { turnId: turn.id }
  })

  orca.panels.handle('turn.add', async (input) => {
    const { doc: path, threadId, role, text } = input as { doc: string; threadId: string; role: string; text: string }
    const doc = await docOf(path)
    const turn: Turn = { id: id('q'), by: 'me', role, status: 'draft', at: new Date().toISOString(), text }
    await changeNotes(doc.path, (file) => void threadIn(file, threadId).turns.push(turn))
    return { turnId: turn.id }
  })

  orca.panels.handle('insight.set', async (input) => {
    const { doc: path, threadId, text } = input as { doc: string; threadId: string; text: string }
    const doc = await docOf(path)
    await changeNotes(doc.path, (file) => void (threadIn(file, threadId).insight = text.trim()))
    return null
  })

  orca.panels.handle('thread.delete', async (input) => {
    const { doc: path, threadId } = input as { doc: string; threadId: string }
    const doc = await docOf(path)
    const turnIds = await changeNotes(doc.path, (file) => {
      const thread = threadIn(file, threadId)
      file.splice(file.findIndex((s) => s.kind === 'thread' && s.thread === thread), 1)
      return thread.turns.map((t) => t.id)
    })
    await changeStored<Job[]>('jobs', [], (jobs) => jobs.filter((j) => !turnIds.includes(j.turnId)))
    return null
  })

  orca.panels.handle('targets', async (input) => {
    const { doc: path, lang } = input as { doc: string; lang: Lang }
    const doc = await docOf(path)
    const sessions = await read<Record<string, string>>('sessions', {})
    const agents: AgentInfo[] = (await agentsIn(doc.workspaceId)).flatMap((a) => {
      if (!a.terminalId) return []
      const key = Object.keys(sessions).find((k) => k.startsWith(`${doc.path}\n`) && sessions[k] === a.terminalId)
      return [{ terminalId: a.terminalId, title: a.title ?? '', agent: a.agent ?? 'agent', state: a.state, since: a.stateStartedAt, ...(key ? { role: roleName(key.split('\n')[1]!) } : {}) }]
    })
    const roles = (await loadRoles(lang)).map(({ prompt: _, ...role }) => role)
    return { agents, roles, rolesDir: ROLES_DIR }
  })

  /** Where requests and replies are exchanged with agents. */
  async function exchangeDir(doc: Doc): Promise<string> {
    const temp = join(doc.root, '.md-reader')
    await mkdir(join(temp, 'requests'), { recursive: true })
    await mkdir(join(temp, 'replies'), { recursive: true })
    await writeFile(join(temp, '.gitignore'), '*\n')
    await Promise.all(['requests', 'replies'].map((name) => removeOld(join(temp, name))))
    return temp
  }
  /** Types one line into an agent's terminal, or starts an agent with it. */
  async function deliver(doc: Doc, target: Target, message: string): Promise<{ terminalId: string; sentAt: number }> {
    const sentAt = Date.now()
    let terminalId: string
    if (target.kind === 'existing') {
      const live = (await agentsIn(doc.workspaceId)).find((a) => a.terminalId === target.terminalId)
      // Without an agent in it, the text would run as a shell command.
      if (!live) throw fail('conflict', 'agentGone')
      if (live.state === 'blocked' || live.state === 'waiting') throw fail('conflict', 'agentBusy')
      terminalId = target.terminalId
      const sent = await orca.host.call('terminal.sendText', { terminalId, text: message, enter: true })
      if (!sent.accepted) throw fail('conflict', 'notAccepted')
    } else {
      terminalId = (await orca.host.call('agent.launch', { workspaceId: doc.workspaceId, agent: target.agent, prompt: message })).terminalId
    }
    return { terminalId, sentAt }
  }

  orca.panels.handle('send', async (input) => {
    const { doc: path, turnIds, target, lang } = input as { doc: string; turnIds: string[]; target: Target; lang: Lang }
    const doc = await docOf(path)
    const roles = await loadRoles(lang)
    const temp = await exchangeDir(doc)

    const file = await loadNotes(doc.path)
    const items = turnIds.map((turnId) => {
      const thread = threadsOf(file).find((t) => t.turns.some((x) => x.id === turnId))
      const turn = thread?.turns.find((x) => x.id === turnId)
      if (!thread || !turn || turn.by !== 'me' || turn.status === 'done') throw fail('invalid_params', 'nothingToSend')
      const role = roles.find((r) => r.name === turn.role)
      if (!role) throw fail('invalid_params', 'unknownRole')
      return { thread, turn, role, replyPath: join(temp, 'replies', `${id('r')}.md`) }
    })
    if (!items.length) throw fail('invalid_params', 'nothingToSend')

    const requestPath = join(temp, 'requests', `${id('req')}.md`)
    await writeFile(requestPath, buildRequest(doc.path, items, lang))
    // Only a file path is typed into the terminal, never text taken from the document.
    const names = [...new Set(items.map((i) => i.role.name))]
    const message = STRINGS[lang].prompt.typed(names.join(', '), relative(doc.root, requestPath))

    const { terminalId, sentAt } = await deliver(doc, target, message)

    await changeStored<Job[]>('jobs', [], (jobs) => [
      ...jobs.filter((j) => !turnIds.includes(j.turnId)),
      ...items.map((i) => ({ turnId: i.turn.id, docPath: doc.path, terminalId, replyPath: i.replyPath, sentAt }))
    ])
    await changeStored<Record<string, string>>('sessions', {}, (all) => ({ ...all, ...Object.fromEntries(names.map((n) => [`${doc.path}\n${n}`, terminalId])) }))
    await changeNotes(doc.path, (now) => {
      for (const t of threadsOf(now).flatMap((x) => x.turns)) if (turnIds.includes(t.id) && t.status === 'draft') t.status = 'sent'
    })
    return { terminalId }
  })

  orca.panels.handle('guide.make', async (input) => {
    const { doc: path, chapters, target, lang, again, ...rest } = input as { doc: string; focus: string; chapters: { title: string; line: number }[]; target: Target; lang: Lang; again: boolean }
    const doc = await docOf(path)
    const focus = cleanFocus(rest.focus)
    // One at a time, so pressing twice cannot start two agents.
    return locked(`guide:${doc.path}`, async () => {
      const { hash } = fingerprint(await readFile(doc.path, 'utf8'))
      const same = (j: Job) => j.docPath === doc.path && j.guide?.focus === focus
      if (!again) {
        const { guides, pending } = await view(doc)
        if (guides.some((g) => g.focus === focus && g.hash === hash) || pending.some((p) => p.focus === focus && !p.stalled)) return { started: false }
      }
      const temp = await exchangeDir(doc)
      const replyPath = join(temp, 'replies', `${id('r')}.md`)
      const requestPath = join(temp, 'requests', `${id('req')}.md`)
      await writeFile(requestPath, buildGuideRequest(doc.path, chapters, focus, replyPath, lang))
      const { terminalId, sentAt } = await deliver(doc, target, STRINGS[lang].prompt.typed(STRINGS[lang].guide, relative(doc.root, requestPath)))
      const job: Job = { turnId: id('g'), docPath: doc.path, terminalId, replyPath, sentAt, guide: { focus, hash, lang } }
      await changeStored<Job[]>('jobs', [], (jobs) => [...jobs.filter((j) => !same(j)), job])
      await changeStored<Record<string, string>>('sessions', {}, (all) => ({ ...all, [`${doc.path}\n${GUIDE}`]: terminalId }))
      return { started: true }
    })
  })

  orca.panels.handle('guide.delete', async (input) => {
    const { doc: path, focus } = input as { doc: string; focus: string }
    const doc = await docOf(path)
    await changeStored<Job[]>('jobs', [], (jobs) => jobs.filter((j) => !(j.docPath === doc.path && j.guide?.focus === focus)))
    if (guidesOf(await loadNotes(doc.path)).some((g) => g.focus === focus)) {
      await changeNotes(doc.path, (file) => void file.splice(file.findIndex((s) => s.kind === 'guide' && s.guide.focus === focus), 1))
    }
    return null
  })

  orca.panels.handle('image', async (input) => {
    const { doc: path, src, offset } = input as { doc: string; src: string; offset: number }
    const doc = await docOf(path)
    const type = IMAGE_TYPES[extname(src).toLowerCase()]
    const file = await realpath(resolve(dirname(doc.path), src)).catch(() => null)
    // The document chooses this path, so it may only reach images inside the workspace.
    if (!type || !file || !inside(doc.root, file) || !IMAGE_TYPES[extname(file).toLowerCase()]) throw fail('invalid_params', 'imageUnavailable')
    const handle = await open(file)
    try {
      const { size } = await handle.stat()
      const buffer = Buffer.alloc(Math.max(0, Math.min(IMAGE_CHUNK, size - offset)))
      const { bytesRead } = await handle.read(buffer, 0, buffer.length, offset)
      return { type, size, data: buffer.subarray(0, bytesRead).toString('base64') }
    } finally {
      await handle.close()
    }
  })
}
