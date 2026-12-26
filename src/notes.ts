// The archive format: a Markdown file people can read and edit, with HTML comments marking
// where each guide, discussion and turn begins. Anything outside them is kept as it is.
import { roleName, type Guide, type Thread, type Turn } from './shared'
import { STRINGS, type Lang, type Strings } from './strings'

type Segment = { kind: 'raw'; text: string } | { kind: 'thread'; thread: Thread } | { kind: 'guide'; guide: Guide }
export type NotesFile = Segment[]

const MARK = /^<!-- md-reader:(guide|thread|insight|turn|end)(?: (\{.*\}))? -->$/

const encodeMeta = (value: unknown): string =>
  JSON.stringify(value).replace(/-/g, '\\u002d').replace(/>/g, '\\u003e')
/** Text that looks like one of our markers must not be read back as one. */
const escapeBody = (text: string): string => text.replace(/^(\\*)<!-- md-reader:/gm, '$1\\<!-- md-reader:')
const unescapeBody = (text: string): string => text.replace(/^(\\*)\\<!-- md-reader:/gm, '$1<!-- md-reader:')

function bodyAfterLabel(lines: string[]): string {
  let i = 0
  while (i < lines.length && !lines[i]!.trim()) i++
  if (lines[i]?.startsWith('**')) i++
  return unescapeBody(lines.slice(i).join('\n').trim())
}

export function parseNotes(source: string): NotesFile {
  const out: NotesFile = []
  let raw: string[] = []
  let thread: Thread | null = null
  let guide: Omit<Guide, 'text'> | null = null
  let part: { kind: 'skip' } | { kind: 'insight' } | { kind: 'turn'; meta: Omit<Turn, 'text'> } = { kind: 'skip' }
  let body: string[] = []

  const flushRaw = () => {
    if (raw.length) out.push({ kind: 'raw', text: raw.join('\n') })
    raw = []
  }
  const closePart = () => {
    if (thread && part.kind === 'insight') thread.insight = bodyAfterLabel(body)
    if (thread && part.kind === 'turn') thread.turns.push({ ...part.meta, role: roleName(part.meta.role), text: bodyAfterLabel(body) })
    part = { kind: 'skip' }
    body = []
  }
  const closeThread = () => {
    if (guide) {
      out.push({ kind: 'guide', guide: { ...guide, text: bodyAfterLabel(body) } })
      guide = null
      body = []
    }
    if (!thread) return
    closePart()
    out.push({ kind: 'thread', thread })
    thread = null
  }

  for (const line of source.split('\n')) {
    const found = MARK.exec(line.trimEnd())
    let meta: Record<string, unknown> | null = null
    if (found?.[2]) {
      try {
        meta = JSON.parse(found[2]) as Record<string, unknown>
      } catch {
        meta = null
      }
    }
    const kind = found?.[1]
    if (kind === 'thread' && typeof meta?.id === 'string' && typeof meta.quote === 'string') {
      closeThread()
      flushRaw()
      // This key order is the written one, so rewriting an unchanged file changes nothing.
      thread = { id: '', quote: '', prefix: '', suffix: '', chapter: '', chapterIndex: 0, line: 0, createdAt: '', ...meta, insight: '', turns: [] } as unknown as Thread
    } else if (kind === 'guide' && typeof meta?.id === 'string' && typeof meta.focus === 'string') {
      closeThread()
      flushRaw()
      body = []
      guide = { id: '', focus: '', hash: '', at: '', ...meta } as unknown as Omit<Guide, 'text'>
    } else if (thread && kind === 'insight') {
      closePart()
      part = { kind: 'insight' }
    } else if (thread && kind === 'turn' && typeof meta?.id === 'string') {
      closePart()
      part = { kind: 'turn', meta: meta as unknown as Omit<Turn, 'text'> }
    } else if ((thread || guide) && kind === 'end') {
      closeThread()
    } else if (thread || guide) {
      body.push(line)
    } else {
      raw.push(line)
    }
  }
  closeThread()
  flushRaw()
  return out
}

const stamp = (iso: string): string => {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const two = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}`
}

function writeThread(thread: Thread, words: Strings['notes']): string {
  const { insight, turns, ...meta } = thread
  const lines = [
    `<!-- md-reader:thread ${encodeMeta(meta)} -->`,
    `## ${thread.chapter.replace(/\s+/g, ' ') || words.fallbackHeading}`,
    '',
    ...thread.quote.trim().split('\n').map((l) => `> ${l}`),
    ''
  ]
  if (insight.trim()) lines.push('<!-- md-reader:insight -->', `**★ ${words.takeaway}**`, '', escapeBody(insight.trim()), '')
  for (const { text, ...turn } of turns) {
    const who = turn.by === 'me' ? words.me : 'AI'
    const draft = turn.status === 'draft' ? ` · ${words.draft}` : ''
    lines.push(
      `<!-- md-reader:turn ${encodeMeta(turn)} -->`,
      `**${who} · ${turn.role} · ${stamp(turn.at)}${draft}**`,
      '',
      escapeBody(text.trim()),
      ''
    )
  }
  lines.push('<!-- md-reader:end -->')
  return lines.join('\n')
}

function writeGuide({ text, ...meta }: Guide, words: Strings['notes']): string {
  const label = [words.guide, meta.focus, stamp(meta.at)].filter(Boolean).join(' · ')
  return [`<!-- md-reader:guide ${encodeMeta(meta)} -->`, `**${label}**`, '', escapeBody(text.trim()), '', '<!-- md-reader:end -->'].join('\n')
}

/** A notes file keeps the language it was started in; the first ones, all Chinese, do not say. */
const LANG = /^<!-- md-reader:lang (en|zh) -->$/m
function langIn(file: NotesFile): Lang {
  for (const s of file) {
    const found = s.kind === 'raw' ? LANG.exec(s.text) : null
    if (found) return found[1] as Lang
  }
  return 'zh'
}

export function writeNotes(file: NotesFile): string {
  const words = STRINGS[langIn(file)].notes
  const text = file.map((s) => (s.kind === 'raw' ? s.text : s.kind === 'guide' ? writeGuide(s.guide, words) : writeThread(s.thread, words))).join('\n')
  return text.endsWith('\n') ? text : `${text}\n`
}

export const threadsOf = (file: NotesFile): Thread[] =>
  file.flatMap((s) => (s.kind === 'thread' ? [s.thread] : []))

export const guidesOf = (file: NotesFile): Guide[] =>
  file.flatMap((s) => (s.kind === 'guide' ? [s.guide] : []))

/** Replaces the guide with the same focus; a first one goes above the discussions. */
export function putGuide(file: NotesFile, guide: Guide): void {
  const old = file.findIndex((s) => s.kind === 'guide' && s.guide.focus === guide.focus)
  if (old >= 0) file[old] = { kind: 'guide', guide }
  else {
    const at = file.findIndex((s) => s.kind === 'thread')
    file.splice(at < 0 ? file.length : at, 0, { kind: 'guide', guide })
  }
}

export const newNotes = (docName: string, lang: Lang): NotesFile => [
  { kind: 'raw', text: `${STRINGS[lang].notes.title(docName)}\n<!-- md-reader:lang ${lang} -->\n\n${STRINGS[lang].notes.source}[${docName}](<${docName}>)\n` }
]
