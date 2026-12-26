// Turning one Markdown text into chapters, and finding quotes in rendered text again.
import { Marked } from './vendor/marked.esm.js'

export type Chapter = { title: string; level: number; line: number; source: string }

const escapeHtml = (text: string): string =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

const marked = new Marked({
  gfm: true,
  renderer: {
    // Documents are untrusted: show raw HTML as text, and never let a link or image load by itself.
    html: ({ text }: { text: string }) => escapeHtml(text),
    image: ({ href, text }: { href: string; text: string }) =>
      `<img data-src="${escapeHtml(href)}" alt="${escapeHtml(text)}">`,
    link(this: { parser: { parseInline(tokens: unknown): string } }, { href, tokens }: { href: string; tokens: unknown }) {
      return `<a data-href="${escapeHtml(href)}" tabindex="0">${this.parser.parseInline(tokens)}</a>`
    }
  }
})
export const render = (source: string): string => marked.parse(source)

const plain = (heading: string): string =>
  heading.replace(/\s+#+\s*$/, '').replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[*_`]/g, '').trim()

/** Splits at the highest heading level used more than once, so a lone title is no chapter level. */
export function splitChapters(text: string, words: { start: string; wholeDocument: string; untitled: string }): Chapter[] {
  const lines = text.split('\n')
  const heads: { line: number; level: number; title: string }[] = []
  let fence = ''
  lines.forEach((line, i) => {
    const mark = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1]
    if (fence) {
      if (mark && mark[0] === fence[0] && mark.length >= fence.length && !line.trim().slice(mark.length)) fence = ''
      return
    }
    if (mark) {
      fence = mark
      return
    }
    const head = /^ {0,3}(#{1,6})\s+(.*)$/.exec(line)
    if (head) heads.push({ line: i, level: head[1]!.length, title: plain(head[2]!) || words.untitled })
  })
  const level = [1, 2, 3].find((l) => heads.filter((h) => h.level === l).length > 1) ?? 0
  const starts = heads.filter((h) => h.level <= level)
  const first = starts[0]?.line ?? lines.length
  const chapters: Chapter[] = []
  if (lines.slice(0, first).join('').trim()) {
    chapters.push({ title: starts.length ? words.start : (heads[0]?.title ?? words.wholeDocument), level, line: 1, source: lines.slice(0, first).join('\n') })
  }
  starts.forEach((h, i) => {
    chapters.push({ title: h.title, level: h.level, line: h.line + 1, source: lines.slice(h.line, starts[i + 1]?.line).join('\n') })
  })
  return chapters.length ? chapters : [{ title: words.wholeDocument, level: 1, line: 1, source: text }]
}

/** Where `quote` is in `text`; when it occurs more than once, the one whose surroundings fit best. */
export function findQuote(text: string, quote: string, prefix: string, suffix: string): number {
  let best = -1
  let bestScore = -1
  for (let at = quote ? text.indexOf(quote) : -1; at >= 0; at = text.indexOf(quote, at + 1)) {
    let score = 0
    while (score < prefix.length && text[at - 1 - score] === prefix[prefix.length - 1 - score]) score++
    let after = 0
    while (after < suffix.length && text[at + quote.length + after] === suffix[after]) after++
    if (score + after > bestScore) {
      bestScore = score + after
      best = at
    }
  }
  return best
}

/** Text without spaces and with plain quote marks, and where each character came from. */
export type Folded = { text: string; at: number[] }
export function fold(text: string): Folded {
  const at: number[] = []
  let out = ''
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!
    if (/\s/.test(c)) continue
    out += /[“”„«»]/.test(c) ? '"' : /[‘’]/.test(c) ? "'" : c
    at.push(i)
  }
  return { text: out, at }
}
/** Where an agent's quote is, though line breaks and quote marks may differ from the document. */
export function findCopied(text: Folded, quote: string): { start: number; end: number } | null {
  const wanted = fold(quote).text.replace(/^(…|\.{3})+|(…|\.{3})+$/g, '')
  // A few characters would match by chance and prove nothing.
  if (wanted.length < 6) return null
  const from = text.text.indexOf(wanted)
  return from < 0 ? null : { start: text.at[from]!, end: text.at[from + wanted.length - 1]! + 1 }
}

/** The source line a quote starts on, or the chapter's own line when formatting hides it. */
export function lineOf(chapter: Chapter, quote: string): number {
  const start = quote.trim().split('\n')[0]!.slice(0, 20)
  const at = start ? chapter.source.indexOf(start) : -1
  return chapter.line + (at < 0 ? 0 : chapter.source.slice(0, at).split('\n').length - 1)
}

/** The document's own language, for fonts, punctuation and line breaking. */
export function documentLang(text: string): string {
  const sample = text.slice(0, 200_000)
  const count = (pattern: RegExp) => sample.match(pattern)?.length ?? 0
  const han = count(/\p{Script=Han}/gu)
  const kana = count(/[\p{Script=Hiragana}\p{Script=Katakana}]/gu)
  const hangul = count(/\p{Script=Hangul}/gu)
  const words = count(/\p{Script=Latin}+/gu)
  if (hangul > han && hangul > words) return 'ko'
  // Japanese always mixes in kana; Chinese quotes it at most now and then.
  if (kana > (han + kana) * 0.1 && han + kana > words) return 'ja'
  return han > words ? 'zh-CN' : 'en'
}
