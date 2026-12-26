// Types and helpers both the editor frame and the worker use.

export type Anchor = {
  quote: string
  /** Rendered text just before and after the quote, to find it again after the file changes. */
  prefix: string
  suffix: string
  chapter: string
  chapterIndex: number
  line: number
}
export type Turn = {
  id: string
  by: 'me' | 'agent'
  role: string
  /** `me` turns only: a draft has not been sent; sent waits for a reply; done has one. */
  status?: 'draft' | 'sent' | 'done'
  at: string
  text: string
}
export type Thread = Anchor & { id: string; createdAt: string; insight: string; turns: Turn[] }

/** An agent's guide to the whole document. One is kept per focus, so none is made twice. */
export type Guide = {
  id: string
  /** What the person cares about; '' for a general guide. */
  focus: string
  /** Fingerprint hash of the document it was made from. */
  hash: string
  at: string
  text: string
}
export const GUIDE = 'guide'
export const cleanFocus = (text: string): string => text.replace(/\s+/g, ' ').trim()

/** Built-in roles had other names at first; notes and settings may still hold them. */
export const roleName = (name: string): string => ({ question: 'ask', discussion: 'discuss' })[name] ?? name

export type RoleInfo = { name: string; label: string; agent?: string; custom: boolean }
export type AgentInfo = {
  terminalId: string
  title: string
  agent: string
  state: string
  /** When it entered that state, in ms. */
  since: number
  /** Set when this plugin already uses the terminal for this document and role. */
  role?: string
}
export type Target = { kind: 'existing'; terminalId: string } | { kind: 'new'; agent: string }
/** `focus` is set, maybe to '', when what is awaited is a guide and not an answer. */
export type Pending = { turnId: string; terminalId: string; state: string; stalled: boolean; focus?: string }
export type NotesView = { threads: Thread[]; guides: Guide[]; pending: Pending[]; notesPath: string }

export type Fingerprint = { hash: string; bytes: number; lines: number }

/** A BOM or CRLF may be lost between disk and editor, so both sides compare the same form. */
export function normalize(text: string): string {
  return text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
}

/** cyrb53: fast, not cryptographic. It only tells the user's own files apart. */
export function hashText(text: string): string {
  let a = 0xdeadbeef
  let b = 0x41c6ce57
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i)
    a = Math.imul(a ^ c, 2654435761)
    b = Math.imul(b ^ c, 1597334677)
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909)
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909)
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36)
}

export function fingerprint(raw: string): Fingerprint {
  const text = normalize(raw)
  return {
    hash: hashText(text),
    bytes: new TextEncoder().encode(text).length,
    lines: text.split('\n').length
  }
}
