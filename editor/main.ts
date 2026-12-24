import { fingerprint, normalize, roleName, type AgentInfo, type Anchor, type NotesView, type RoleInfo, type Target, type Thread, type Turn } from '../src/shared'
import { STRINGS, langOf, type ErrorKey } from '../src/strings'
import { documentLang, findQuote, lineOf, render, splitChapters, type Chapter } from './book'
import { NEW_AGENTS, agentIcon, agentName } from './agents'
import { css } from './style'

type Props = Record<string, unknown>
/** Small DOM builder; strings always become text, never HTML. */
function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props = {}, ...children: (Node | string | null | false)[]): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag)
  for (const [key, value] of Object.entries(props)) {
    if (key.startsWith('on')) node.addEventListener(key.slice(2), value as EventListener)
    else if (key === 'class') node.className = value as string
    else if (key.includes('-')) node.setAttribute(key, String(value))
    else (node as unknown as Props)[key] = value
  }
  node.append(...children.filter((c): c is Node | string => c !== null && c !== false))
  return node
}
const ask = <T,>(name: string, input: unknown, timeoutMs?: number): Promise<T> =>
  orca.plugin.request(name as never, input as never, timeoutMs ? { timeoutMs } : undefined) as Promise<T>

// The locale is only known once the session is ready, and everything below shows text.
const session = await orca.document!.session()
const lang = langOf(orca.locale)
const t = STRINGS[lang]
document.documentElement.lang = lang === 'zh' ? 'zh-CN' : 'en'
const SEND = `${t.send} ${/mac/i.test(navigator.platform) ? '⌘↵' : 'Ctrl+Enter'}`

const reason = (error: unknown): string => {
  const message = error instanceof Error ? error.message : String(error)
  const key = /md-reader:(\w+)/.exec(message)?.[1]
  return t.errors[key as ErrorKey] ?? message
}

let text = ''
let chapters: Chapter[] = []
let current = 0
let docPath: string | null = null
let threads: Thread[] = []
let pending = new Map<string, NotesView['pending'][number]>()
let roles: RoleInfo[] = []
let agents: AgentInfo[] = []
let role = 'discuss'
let target = '' // '' picks this role's own session, else 't:<terminalId>' or 'n:<agent>'
let activeThread = ''
let showAll = false
let sideOpen: boolean | null = null // null: open when the chapter has discussions and there is room
let draftAnchor: Anchor | null = null
let lost = new Set<string>()
/** Half-typed replies and insights, kept across redraws. */
const typing = new Map<string, string>()
let editingInsight = ''
let confirmDelete = ''
/** Ids of the answers already looked at; null until this document's list is loaded. */
let seen: Set<string> | null = null
const SIZES = { min: 13, max: 26, normal: 16 }
let fontSize = SIZES.normal

document.head.append(el('style', { textContent: css }))
const notice = el('div', { class: 'notice', hidden: true, role: 'status' })
const title = el('div', { class: 'title muted' })
const batch = el('button', { class: 'primary', hidden: true, onclick: () => void sendDrafts() })
const sideButton = el('button', { onclick: () => {
  // With a new answer in another chapter, go to it rather than close the column.
  const waiting = threads.find(isUnread)
  if (waiting && !showAll && !inChapter(current).some(isUnread)) {
    sideOpen = true
    showAll = true
    return activate(waiting.id, false)
  }
  sideOpen = side.hidden
  drawSide()
} }, t.discussions)
const smaller = el('button', { title: t.smallerText, 'aria-label': t.smallerText, onclick: () => resize(fontSize - 1) }, 'A−')
const larger = el('button', { title: t.largerText, 'aria-label': t.largerText, onclick: () => resize(fontSize + 1) }, 'A+')
const toc = el('nav', { class: 'toc', 'aria-label': t.contents, hidden: innerWidth <= 1000 })
const article = el('article')
const pager = el('div', { class: 'pager' })
const page = el('div', { class: 'page', tabIndex: -1 }, article, pager)
const side = el('aside', { class: 'side', 'aria-label': t.discussions })
const askButton = el('button', { class: 'ask', hidden: true, onclick: () => openComposer() }, t.askOrDiscuss)
const composer = el('div', { class: 'composer', hidden: true, role: 'dialog', 'aria-label': t.composerLabel })
document.body.append(
  el('div', { class: 'bar' }, el('button', { onclick: () => { toc.hidden = !toc.hidden } }, t.contents), title, smaller, larger, batch, sideButton),
  notice,
  el('div', { class: 'main' }, toc, page, side),
  askButton,
  composer
)

function say(message: string, isError = false, ...actions: Node[]) {
  notice.replaceChildren(el('span', { class: isError ? 'error' : '' }, message), ...actions)
  if (!actions.length) notice.append(el('button', { onclick: () => { notice.hidden = true } }, t.gotIt))
  notice.hidden = false
}
async function attempt(run: () => Promise<unknown>): Promise<boolean> {
  try {
    await run()
    return true
  } catch (error) {
    say(reason(error), true)
    return false
  }
}

// ---- Reading ----

function resize(size: number, keep = true) {
  fontSize = Math.max(SIZES.min, Math.min(SIZES.max, Math.round(size)))
  const place = page.scrollTop / Math.max(1, page.scrollHeight)
  page.style.setProperty('--size', `${fontSize}px`)
  if (keep) {
    page.scrollTop = place * page.scrollHeight
    void orca.storage.set('fontSize', fontSize).catch(() => undefined)
  }
  smaller.disabled = fontSize === SIZES.min
  larger.disabled = fontSize === SIZES.max
}

// ---- Unread answers ----

const isUnread = (thread: Thread): boolean =>
  seen !== null && thread.turns.some((t) => t.by === 'agent' && !seen!.has(t.id))
const unreadDot = () => el('span', { class: 'unread', role: 'img', 'aria-label': t.newAnswer })

/** An answer counts as read once it is on screen while the person is using the discussion column. */
function markSeen() {
  if (!seen || side.hidden || !(side.matches(':hover') || side.contains(document.activeElement))) return
  const view = side.getBoundingClientRect()
  let changed = false
  for (const node of side.querySelectorAll<HTMLElement>('[data-answer]')) {
    const box = node.getBoundingClientRect()
    if (seen.has(node.dataset.answer!) || box.top > view.bottom - 24 || box.bottom < view.top) continue
    seen.add(node.dataset.answer!)
    changed = true
  }
  if (!changed) return
  void orca.storage.set(`seen:${docPath}`, [...seen]).catch(() => undefined)
  drawToc()
  drawSideButton()
  // Only take the dots away: a full redraw here could swallow the click that caused it.
  for (const card of side.querySelectorAll<HTMLElement>('.card')) {
    const thread = threads.find((t) => t.id === card.dataset.card)
    if (thread && !isUnread(thread)) card.querySelector('.unread')?.remove()
  }
}
function drawSideButton() {
  sideButton.replaceChildren(threads.length ? `${t.discussions} ${threads.length}` : t.discussions, ...(threads.some(isUnread) ? [unreadDot()] : []))
}
for (const event of ['pointermove', 'scroll', 'focusin', 'click']) side.addEventListener(event, markSeen)

const threadChapter = (thread: Thread): number => {
  if (chapters[thread.chapterIndex]?.title === thread.chapter) return thread.chapterIndex
  const byTitle = chapters.findIndex((c) => c.title === thread.chapter)
  return byTitle >= 0 ? byTitle : -1
}
const placed = new Map<string, number>()
/** The chapter each discussion belongs to, searching the whole document only when it moved. */
function placeThreads() {
  const texts = new Map<number, string>()
  const textOf = (i: number): string => {
    if (!texts.has(i)) {
      const box = document.createElement('template')
      box.innerHTML = render(chapters[i]!.source)
      texts.set(i, box.content.textContent ?? '')
    }
    return texts.get(i)!
  }
  lost = new Set()
  for (const t of threads) {
    if (placed.has(t.id)) {
      if (placed.get(t.id) === -1) lost.add(t.id)
      continue
    }
    const guess = threadChapter(t)
    let at = guess >= 0 && textOf(guess).includes(t.quote) ? guess : -1
    if (at < 0) at = chapters.findIndex((_, i) => i !== guess && textOf(i).includes(t.quote))
    placed.set(t.id, at)
    if (at < 0) lost.add(t.id)
  }
}
const inChapter = (index: number): Thread[] => threads.filter((t) => placed.get(t.id) === index)

function textNodes(): Text[] {
  const walker = document.createTreeWalker(article, NodeFilter.SHOW_TEXT)
  const nodes: Text[] = []
  while (walker.nextNode()) nodes.push(walker.currentNode as Text)
  return nodes
}

function drawMarks() {
  for (const mark of article.querySelectorAll('mark')) mark.replaceWith(...mark.childNodes)
  article.normalize()
  for (const thread of inChapter(current)) {
    const start = findQuote(article.textContent ?? '', thread.quote, thread.prefix, thread.suffix)
    if (start < 0) continue
    const end = start + thread.quote.length
    let at = 0
    for (const node of textNodes()) {
      const from = Math.max(start, at)
      const to = Math.min(end, at + node.data.length)
      const base = at
      at += node.data.length
      if (from >= to || !node.data.slice(from - base, to - base).trim()) continue
      const part = node.splitText(from - base)
      part.splitText(to - from)
      const mark = el('mark', { 'data-thread': thread.id, class: thread.id === activeThread ? 'on' : '' })
      part.replaceWith(mark)
      mark.append(part)
    }
  }
}

function drawToc() {
  toc.replaceChildren(
    ...chapters.map((c, i) => {
      const count = inChapter(i).length
      return el(
        'button',
        { class: i === current ? 'on' : '', title: c.title, onclick: () => { showChapter(i); if (innerWidth <= 1000) toc.hidden = true } },
        el('span', {}, c.title),
        inChapter(i).some(isUnread) && unreadDot(),
        count > 0 && el('span', { class: 'count' }, String(count))
      )
    })
  )
}

function showChapter(index: number, scroll = 0) {
  current = Math.max(0, Math.min(index, chapters.length - 1))
  const chapter = chapters[current]!
  article.innerHTML = render(chapter.source)
  title.textContent = `${chapter.title}　${current + 1} / ${chapters.length}`
  pager.replaceChildren(
    el('button', { class: 'line', disabled: current === 0, onclick: () => showChapter(current - 1) }, t.previous),
    el('button', { class: 'line', disabled: current === chapters.length - 1, onclick: () => showChapter(current + 1) }, t.next)
  )
  askButton.hidden = true
  drawMarks()
  drawToc()
  drawSide()
  toc.querySelector('.on')?.scrollIntoView({ block: 'nearest' })
  page.scrollTop = scroll
  void loadImages()
  rememberPlace()
}

async function loadImages() {
  const doc = docPath
  if (!doc) return
  for (const img of article.querySelectorAll<HTMLImageElement>('img[data-src]')) {
    const src = img.dataset.src!
    if (img.src) continue
    if (/^[a-z][a-z0-9+.-]*:|^\/\//i.test(src)) {
      img.alt = t.webImage(img.alt || src)
      continue
    }
    try {
      let path = src
      try { path = decodeURIComponent(src) } catch { /* a literal % in the name */ }
      const parts: string[] = []
      for (let offset = 0, size = 1, type = ''; offset < size; ) {
        const piece = await ask<{ type: string; size: number; data: string }>('image', { doc, src: path, offset })
        const bytes = Math.floor((piece.data.length * 3) / 4) - (piece.data.endsWith('==') ? 2 : piece.data.endsWith('=') ? 1 : 0)
        if (!bytes) break
        parts.push(piece.data)
        offset += bytes
        size = piece.size
        type = piece.type
        if (!img.isConnected) return
        // Each piece but the last is a multiple of 3 bytes, so the base64 joins cleanly.
        if (offset >= size) img.src = `data:${type};base64,${parts.join('')}`
      }
    } catch {
      img.alt = t.badImage(img.alt || src)
    }
  }
}

let placeTimer = 0
function rememberPlace() {
  clearTimeout(placeTimer)
  placeTimer = window.setTimeout(() => {
    if (docPath) void orca.storage.set(`place:${docPath}`, { chapter: current, scroll: page.scrollTop }).catch(() => undefined)
  }, 400)
}
page.addEventListener('scroll', () => { askButton.hidden = true; rememberPlace() })

article.addEventListener('click', (event) => {
  const node = event.target as Element
  const href = node.closest<HTMLElement>('a[data-href]')?.dataset.href
  if (href && /^https?:\/\//i.test(href)) void orca.shell?.openExternal(href)
  const id = node.closest<HTMLElement>('mark')?.dataset.thread
  if (id && getSelection()?.isCollapsed) {
    sideOpen = true
    activate(id, false)
  }
})

function activate(id: string, scrollText: boolean) {
  activeThread = id
  const thread = threads.find((t) => t.id === id)
  const at = thread ? (placed.get(id) ?? -1) : -1
  if (scrollText && at >= 0 && at !== current) showChapter(at)
  else { drawMarks(); drawSide() }
  if (scrollText) article.querySelector(`mark[data-thread="${CSS.escape(id)}"]`)?.scrollIntoView({ block: 'center' })
  else side.querySelector('.card.on')?.scrollIntoView({ block: 'nearest' })
}

// ---- Selecting and asking ----

function readSelection(): { anchor: Anchor; box: DOMRect } | null {
  const selection = getSelection()
  if (!selection?.rangeCount || selection.isCollapsed) return null
  const range = selection.getRangeAt(0)
  if (!article.contains(range.commonAncestorContainer)) return null
  const before = document.createRange()
  before.selectNodeContents(article)
  before.setEnd(range.startContainer, range.startOffset)
  const all = article.textContent ?? ''
  const raw = range.toString()
  const quote = raw.trim()
  if (!quote) return null
  const start = before.toString().length + raw.indexOf(quote)
  const chapter = chapters[current]!
  return {
    anchor: {
      quote,
      prefix: all.slice(Math.max(0, start - 40), start),
      suffix: all.slice(start + quote.length, start + quote.length + 40),
      chapter: chapter.title,
      chapterIndex: current,
      line: lineOf(chapter, quote)
    },
    box: range.getBoundingClientRect()
  }
}
function offerAsk() {
  const found = composer.hidden && docPath ? readSelection() : null
  askButton.hidden = !found
  if (!found) return
  askButton.style.left = `${Math.max(8, Math.min(found.box.right - 40, innerWidth - 120))}px`
  askButton.style.top = `${Math.max(44, Math.min(found.box.bottom + 6, innerHeight - 40))}px`
}
document.addEventListener('mouseup', () => setTimeout(offerAsk))
document.addEventListener('keyup', (event) => { if (event.shiftKey || event.key === 'Shift') offerAsk() })
askButton.addEventListener('mousedown', (event) => event.preventDefault()) // keep the selection

const roleLabel = (name: string): string => roles.find((r) => r.name === name)?.label ?? name

function defaultTarget(name: string): string {
  const own = agents.find((a) => a.role === name)
  return own ? `t:${own.terminalId}` : `n:${roles.find((r) => r.name === name)?.agent ?? 'claude'}`
}
const chosen = (): string => {
  const alive = target.startsWith('n:') || agents.some((a) => `t:${a.terminalId}` === target)
  return target && alive ? target : defaultTarget(role)
}
const toTarget = (value: string): Target =>
  value.startsWith('t:') ? { kind: 'existing', terminalId: value.slice(2) } : { kind: 'new', agent: value.slice(2) }

function rolePicker(redraw: () => void): HTMLElement {
  return el('div', { class: 'roles', role: 'group', 'aria-label': t.role },
    ...roles.map((r) => el('button', { class: r.name === role ? 'on' : '', title: r.name, 'aria-pressed': r.name === role,
      onclick: () => { role = r.name; target = ''; void orca.storage.set('role', role).catch(() => undefined); redraw() } }, r.label)))
}
const ago = (ms: number): string => {
  const minutes = Math.floor((Date.now() - ms) / 60_000)
  if (minutes < 1) return t.justNow
  const [n, unit] = minutes < 60 ? [minutes, 'minute' as const] : minutes < 1440 ? [Math.floor(minutes / 60), 'hour' as const] : [Math.floor(minutes / 1440), 'day' as const]
  return new Intl.RelativeTimeFormat(lang, { style: 'narrow' }).format(-n, unit)
}
const needsPerson = (a: AgentInfo): boolean => a.state === 'blocked' || a.state === 'waiting'

let closeMenu = () => {}
/** Shows the agent the message will go to; pressing it opens a menu laid out like Orca's own. */
function targetPicker(redraw: () => void): HTMLElement {
  const value = chosen()
  const running = agents.find((a) => `t:${a.terminalId}` === value)
  const id = running?.agent ?? value.slice(2)
  const label = running ? [agentName(id), running.role && roleLabel(running.role)].filter(Boolean).join(' · ') : t.newShort(agentName(id))
  const button = el('button', { class: 'target line', title: running?.title || label, 'aria-haspopup': 'menu', 'aria-label': `${t.sendTo}: ${label}`,
    onclick: () => openTargets(button, redraw) }, agentIcon(id), el('span', { class: 'name' }, label), el('span', { class: 'caret', 'aria-hidden': 'true' }, '▾'))
  return button
}
function openTargets(anchor: HTMLElement, redraw: () => void) {
  closeMenu()
  const value = chosen()
  const row = (key: string, icon: string, name: string, detail: string, state = '', disabled = false) =>
    el('button', { class: `item${key === value ? ' on' : ''}`, role: 'menuitemradio', 'aria-checked': key === value, disabled, title: name,
      onclick: () => { target = key; closeMenu(); redraw() } },
      state !== '' && el('span', { class: `state ${state}`, 'aria-hidden': 'true' }, state === 'done' ? '✓' : ''),
      agentIcon(icon), el('span', { class: 'words' }, el('span', { class: 'name' }, name), detail ? el('span', { class: 'detail' }, detail) : null))
  // This document's own sessions first, then whatever changed most recently.
  const sorted = [...agents].sort((a, b) => Number(!!b.role) - Number(!!a.role) || b.since - a.since)
  const names = new Set([...NEW_AGENTS, ...roles.flatMap((r) => (r.agent ? [r.agent] : []))])
  const menu = el('div', { class: 'menu', role: 'menu', 'aria-label': t.sendTo },
    ...(sorted.length ? [el('div', { class: 'heading' }, t.sendTo), ...sorted.map((a) =>
      row(`t:${a.terminalId}`, a.agent, a.title || agentName(a.agent),
        [agentName(a.agent), a.role && roleLabel(a.role), t.states[a.state] ?? a.state, ago(a.since)].filter(Boolean).join(' · '), a.state, needsPerson(a))),
      el('hr')] : []),
    el('div', { class: 'heading' }, t.newAgent),
    ...[...names].map((n) => row(`n:${n}`, n, agentName(n), '')))
  document.body.append(menu)
  const from = anchor.getBoundingClientRect()
  const below = innerHeight - from.bottom - 12
  const above = from.top - 12
  const up = below < Math.min(menu.scrollHeight, 320) && above > below
  menu.style.maxHeight = `${Math.max(120, Math.min(440, up ? above : below))}px`
  menu.style.left = `${Math.max(8, Math.min(from.left, innerWidth - menu.offsetWidth - 8))}px`
  menu.style.top = `${up ? from.top - menu.offsetHeight - 4 : from.bottom + 4}px`
  const items = () => [...menu.querySelectorAll<HTMLButtonElement>('.item:not(:disabled)')]
  const outside = (event: Event) => { if (!menu.contains(event.target as Node) && !anchor.contains(event.target as Node)) closeMenu() }
  closeMenu = () => {
    menu.remove()
    document.removeEventListener('pointerdown', outside, true)
    window.removeEventListener('resize', closeMenu)
    closeMenu = () => {}
  }
  document.addEventListener('pointerdown', outside, true)
  window.addEventListener('resize', closeMenu)
  menu.addEventListener('keydown', (event) => {
    const all = items()
    const at = all.indexOf(document.activeElement as HTMLButtonElement)
    const to = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: all.length - 1 }[event.key]
    if (to !== undefined) all[(to + all.length) % all.length]?.focus()
    else if (event.key === 'Escape' || event.key === 'Tab') { closeMenu(); if (anchor.isConnected) anchor.focus() }
    else return
    event.preventDefault()
    event.stopPropagation() // Escape closes the menu, not the box it was opened from
  })
  ;(menu.querySelector<HTMLButtonElement>('.item.on:not(:disabled)') ?? items()[0])?.focus()
}
async function refreshTargets() {
  if (!docPath) return
  const got = await ask<{ agents: AgentInfo[]; roles: RoleInfo[] }>('targets', { doc: docPath, lang })
  agents = got.agents
  roles = got.roles
  if (!roles.some((r) => r.name === role)) role = roles[0]!.name
}

function openComposer() {
  const found = readSelection()
  if (!found) return
  draftAnchor = found.anchor
  askButton.hidden = true
  const box = el('textarea', { placeholder: t.composerHint, rows: 4 })
  const submit = async (send: boolean) => {
    const value = box.value.trim()
    if (!value || !draftAnchor || !docPath) return box.focus()
    const to = toTarget(chosen())
    for (const b of composer.querySelectorAll('button')) b.disabled = true
    const ok = await attempt(async () => {
      const { turnId } = await ask<{ turnId: string }>('thread.create', { doc: docPath, anchor: draftAnchor, role, text: value, lang })
      closeComposer()
      sideOpen = true
      await refresh()
      activate(threads.find((t) => t.turns.some((x) => x.id === turnId))?.id ?? '', false)
      if (send) await sendTurns([turnId], to)
    })
    if (!ok) for (const b of composer.querySelectorAll('button')) b.disabled = false
  }
  const draw = () => {
    composer.replaceChildren(
      box,
      el('div', { class: 'row' }, rolePicker(() => { draw(); box.focus() })),
      el('div', { class: 'row' }, targetPicker(() => { draw(); box.focus() }), el('span', { class: 'grow' }),
        el('button', { onclick: () => void submit(false) }, t.saveDraft),
        el('button', { class: 'primary', onclick: () => void submit(true) }, SEND))
    )
  }
  draw()
  box.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey) && !event.isComposing) void submit(true)
  })
  composer.hidden = false
  const height = composer.offsetHeight
  composer.style.left = `${Math.max(12, Math.min(found.box.left, innerWidth - composer.offsetWidth - 12))}px`
  composer.style.top = `${Math.max(12, found.box.bottom + 8 + height > innerHeight ? Math.min(found.box.top - height - 8, innerHeight - height - 12) : found.box.bottom + 8)}px`
  box.focus()
  void refreshTargets().then(() => { if (!composer.hidden) { draw(); box.focus() } }, (error) => say(reason(error), true))
}
function closeComposer() {
  closeMenu()
  composer.hidden = true
  draftAnchor = null
}
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && !event.isComposing && !composer.hidden) {
    if (!composer.querySelector('textarea')?.value.trim()) closeComposer()
    else say(t.unsent, false, el('button', { onclick: () => { closeComposer(); notice.hidden = true } }, t.discard), el('button', { onclick: () => { notice.hidden = true } }, t.keepWriting))
  }
})

async function sendTurns(turnIds: string[], to: Target) {
  await ask('send', { doc: docPath, turnIds, target: to, lang }, 60_000)
  await refreshTargets()
  await refresh()
}
const drafts = (): Turn[] => threads.flatMap((t) => t.turns).filter((t) => t.status === 'draft')
async function sendDrafts() {
  batch.disabled = true
  await attempt(async () => {
    await refreshTargets()
    // One message per role, so each goes to that role's own session.
    for (const name of new Set(drafts().map((t) => t.role))) {
      await sendTurns(drafts().filter((t) => t.role === name).map((t) => t.id), toTarget(defaultTarget(name)))
    }
  })
  batch.disabled = false
}

// ---- Discussions ----

function turnView(turn: Turn): HTMLElement {
  const body = el('div', { class: turn.by === 'me' ? 'mine' : '' })
  if (turn.by === 'me') body.textContent = turn.text
  else {
    body.innerHTML = render(turn.text)
    for (const img of body.querySelectorAll('img')) img.replaceWith(img.alt)
  }
  return el('div', { class: 'turn', ...(turn.by === 'agent' ? { 'data-answer': turn.id } : {}) }, el('div', { class: 'who' }, turn.by === 'me' ? t.me : 'AI', el('span', {}, roleLabel(turn.role))), body)
}

function statusView(turn: Turn): HTMLElement | null {
  const resend = (label: string) => el('button', { class: 'line', onclick: () => void attempt(async () => {
    await refreshTargets()
    await sendTurns([turn.id], toTarget(defaultTarget(turn.role)))
  }) }, label)
  if (turn.status === 'draft') return el('div', { class: 'status' }, t.draft, resend(t.send))
  if (turn.status !== 'sent') return null
  const job = pending.get(turn.id)
  if (!job) return el('div', { class: 'status' }, t.noAnswer, resend(t.resend))
  if (job.state === 'blocked' || job.state === 'waiting') return el('div', { class: 'status error' }, t.agentWaiting)
  if (job.stalled) return el('div', { class: 'status' }, t.agentStopped, resend(t.resend))
  return el('div', { class: 'status' }, el('span', { class: 'dot' }), t.answering)
}

function editBox(key: string, placeholder: string, initial: string): HTMLTextAreaElement {
  const box = el('textarea', { placeholder, value: typing.get(key) ?? initial, 'data-key': key, rows: 3 })
  box.addEventListener('input', () => typing.set(key, box.value))
  return box
}

function threadView(thread: Thread): HTMLElement {
  const on = thread.id === activeThread
  const last = thread.turns[thread.turns.length - 1]
  const card = el('div', { class: `card${on ? ' on' : ''}`, 'data-card': thread.id },
    isUnread(thread) && unreadDot(),
    el('button', { class: 'quote', title: t.backToText, onclick: () => activate(thread.id, true) }, thread.quote),
    lost.has(thread.id) && el('div', { class: 'status' }, t.lost),
    showAll && el('div', { class: 'status' }, thread.chapter),
    thread.insight && editingInsight !== thread.id ? el('div', { class: 'insight' }, `★ ${thread.insight}`) : null
  )
  if (!on) {
    if (last) card.append(el('div', { class: 'status' }, t.messages(thread.turns.length), el('button', { onclick: () => activate(thread.id, false) }, t.expand)))
    const open = thread.turns.map(statusView).filter((s) => s !== null)
    card.append(...open.slice(-1))
    return card
  }
  for (const turn of thread.turns) {
    card.append(turnView(turn))
    const status = statusView(turn)
    if (status) card.append(status)
  }
  if (editingInsight === thread.id) {
    const key = `insight:${thread.id}`
    const box = editBox(key, t.takeawayHint, thread.insight)
    const done = () => { editingInsight = ''; typing.delete(key) }
    card.append(el('div', { class: 'row' }, box),
      el('div', { class: 'row' }, el('span', { class: 'grow' }), el('button', { onclick: () => { done(); drawSide() } }, t.cancel),
        el('button', { class: 'primary', onclick: () => void attempt(async () => {
          await ask('insight.set', { doc: docPath, threadId: thread.id, text: box.value })
          done()
          await refresh()
        }) }, t.saveTakeaway)))
    return card
  }
  const key = `reply:${thread.id}`
  const box = editBox(key, t.replyHint, '')
  const reply = async () => {
    const value = box.value.trim()
    if (!value) return box.focus()
    const to = toTarget(chosen())
    await attempt(async () => {
      const { turnId } = await ask<{ turnId: string }>('turn.add', { doc: docPath, threadId: thread.id, role, text: value })
      typing.delete(key)
      await refresh()
      await sendTurns([turnId], to)
    })
  }
  box.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey) && !event.isComposing) void reply()
  })
  card.append(
    el('div', { class: 'row' }, box),
    el('div', { class: 'row' }, rolePicker(drawSide), el('span', { class: 'grow' }), targetPicker(drawSide)),
    el('div', { class: 'row' },
      el('button', { class: 'line', onclick: () => { editingInsight = thread.id; drawSide() } }, thread.insight ? t.editTakeaway : t.addTakeaway),
      confirmDelete === thread.id
        ? el('button', { class: 'error', onclick: () => void attempt(async () => { await ask('thread.delete', { doc: docPath, threadId: thread.id }); confirmDelete = ''; await refresh() }) }, t.confirmDelete)
        : el('button', { class: 'muted', onclick: () => { confirmDelete = thread.id; drawSide() } }, t.remove),
      el('span', { class: 'grow' }),
      el('button', { class: 'primary', onclick: () => void reply() }, SEND))
  )
  return card
}

function drawSide() {
  const here = inChapter(current)
  side.hidden = !(sideOpen ?? (here.length > 0 && innerWidth > 760))
  drawSideButton()
  const waiting = drafts().length
  batch.hidden = waiting < 2
  batch.textContent = t.sendDrafts(waiting)
  if (side.hidden) return
  const focused = document.activeElement as HTMLTextAreaElement | null
  const key = side.contains(focused) ? focused?.dataset.key : undefined
  const range = key ? ([focused!.selectionStart, focused!.selectionEnd] as const) : null
  const top = side.scrollTop
  const list = showAll ? threads : [...here, ...threads.filter((t) => t.id === activeThread && !here.includes(t))]
  side.replaceChildren(
    el('div', { class: 'tabs' },
      el('button', { class: showAll ? '' : 'on', onclick: () => { showAll = false; drawSide() } }, t.thisChapter(here.length)),
      el('button', { class: showAll ? 'on' : '', onclick: () => { showAll = true; drawSide() } }, t.all(threads.length))),
    ...(list.length ? list.map(threadView) : [el('p', { class: 'muted' }, t.empty)])
  )
  side.scrollTop = top
  if (key && range) {
    const box = side.querySelector<HTMLTextAreaElement>(`textarea[data-key="${CSS.escape(key)}"]`)
    box?.focus()
    box?.setSelectionRange(...range)
  }
  markSeen()
}

// ---- Keeping up to date ----

let lastView = ''
let pollTimer = 0
async function refresh() {
  if (!docPath) return
  const doc = docPath
  const got = await ask<NotesView>('notes', { doc })
  if (doc !== docPath) return
  threads = got.threads
  pending = new Map(got.pending.map((p) => [p.turnId, p]))
  clearTimeout(pollTimer)
  if (pending.size) pollTimer = window.setTimeout(() => void refresh().catch((error) => say(reason(error), true)), 2_000)
  const next = JSON.stringify(got)
  // Redrawing drops a text selection, so only do it when something changed.
  if (next === lastView) return
  lastView = next
  if (!seen) {
    const stored = await orca.storage.get(`seen:${doc}`).catch(() => null)
    if (doc !== docPath) return
    const answers = threads.flatMap((t) => t.turns).filter((t) => t.by === 'agent').map((t) => t.id)
    // Answers from before this feature are not news.
    seen = new Set(Array.isArray(stored) ? (stored as string[]) : answers)
    if (!Array.isArray(stored)) void orca.storage.set(`seen:${doc}`, answers).catch(() => undefined)
  }
  placeThreads()
  if (getSelection()?.isCollapsed !== false || side.contains(getSelection()!.anchorNode)) drawMarks()
  drawToc()
  drawSide()
}
orca.plugin.on('notes.changed' as never, () => void refresh().catch(() => undefined))
window.addEventListener('focus', () => void refresh().catch(() => undefined))

async function useDocument(path: string) {
  if (path !== docPath) seen = null
  docPath = path
  title.title = path
  notice.hidden = true
  lastView = ''
  await Promise.all([refreshTargets(), refresh()])
  const place = (await orca.storage.get(`place:${path}`)) as { chapter: number; scroll: number } | null
  if (place && current === 0) showChapter(place.chapter, place.scroll)
  else void loadImages()
}

async function identify() {
  const { matches } = await ask<{ matches: string[] }>('identify', { print: fingerprint(text), known: docPath }, 60_000)
  if (matches.length === 1) return useDocument(matches[0]!)
  docPath = null
  if (!matches.length) {
    return say(t.noFile, false,
      el('button', { class: 'line', onclick: () => void attempt(identify) }, t.retry))
  }
  say(t.whichFile, false,
    ...matches.map((m) => el('button', { class: 'line', title: m, onclick: () => void attempt(async () => { await ask('pick', { doc: m }); await useDocument(m) }) }, m.split('/').slice(-3).join('/'))))
}

function load(value: string) {
  text = normalize(value)
  chapters = splitChapters(text, t)
  const own = documentLang(text)
  article.lang = toc.lang = own
  page.classList.toggle('latin', own === 'en')
  placed.clear()
  placeThreads()
}
const savedSize = await orca.storage.get('fontSize').catch(() => null)
resize(typeof savedSize === 'number' ? savedSize : SIZES.normal, false)
load(session.value)
showChapter(0)
session.onReplace((value) => {
  const scroll = page.scrollTop
  load(value)
  showChapter(current, scroll)
  void attempt(identify)
})
const savedRole = await orca.storage.get('role').catch(() => null)
if (typeof savedRole === 'string') role = roleName(savedRole)
await attempt(identify)
