import { useEffect, useMemo, useRef, useState, type RefObject } from 'react'
import IconDown from '~icons/solar/alt-arrow-down-linear'
import IconUp from '~icons/solar/alt-arrow-up-linear'
import IconClose from '~icons/solar/close-circle-bold'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useCommand } from '@/lib/commands'
import type { HistoryMessage } from '@/lib/types'
import { cn } from '@/lib/utils'
import { findMatches, findPattern, startAt, type FindOptions, type Match } from './find'

/** The CSS highlights find paints: every match, and the one it is on. */
const ALL = 'razh-find'
const CURRENT = 'razh-find-current'

/**
 * Marks every visible match in the rendered rows with the CSS Custom
 * Highlight API, which colors text without touching the DOM, so markdown,
 * virtualization and streaming are unaffected. A match split across nodes
 * (half bold, half plain) is counted but not painted.
 * ponytail: text nodes only; repainted on scroll and on change, enough for a chat's visible rows.
 */
function paint(root: HTMLElement | null, re: RegExp | undefined, current: Match | undefined) {
  if (typeof CSS === 'undefined' || !('highlights' in CSS)) return
  if (!root || !re) {
    CSS.highlights.delete(ALL)
    CSS.highlights.delete(CURRENT)
    return
  }
  const all: Range[] = []
  let here: Range | undefined
  for (const rowEl of root.querySelectorAll<HTMLElement>('[data-index]')) {
    const row = Number(rowEl.dataset.index)
    let nth = 0
    let last: Range | undefined
    const walker = document.createTreeWalker(rowEl, NodeFilter.SHOW_TEXT)
    for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
      re.lastIndex = 0
      for (let m = re.exec(node.data); m; m = re.exec(node.data)) {
        if (m[0] === '') {
          re.lastIndex++
          continue
        }
        const range = new Range()
        range.setStart(node, m.index)
        range.setEnd(node, m.index + m[0].length)
        all.push(range)
        if (current?.row === row && current.nth === nth) here = range
        last = range
        nth++
      }
    }
    // The text on screen can hold fewer matches than the source (markdown syntax); the row's last one stands in.
    if (current?.row === row && !here) here = last
  }
  CSS.highlights.set(ALL, new Highlight(...all))
  if (here) CSS.highlights.set(CURRENT, new Highlight(here))
  else CSS.highlights.delete(CURRENT)
}

/** An option of the search (case, word, regex) as a glyph that inverts while on; its name and key in a tooltip. */
function Toggle({ on, label, onClick, children }: { on: boolean; label: string; onClick: () => void; children: string }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-pressed={on}
          aria-label={label}
          onClick={onClick}
          className={cn(
            'squircle pressable grid h-6 min-w-6 place-items-center rounded-md px-1 font-mono text-2xs transition-colors duration-150',
            on ? 'bg-ink text-paper' : 'text-ink-3 hover:bg-paper-2 hover:text-ink',
          )}
        >
          {children}
        </button>
      </TooltipTrigger>
      <TooltipContent side="bottom">{label}</TooltipContent>
    </Tooltip>
  )
}

/**
 * ⌘F in a chat: an editor-style find bar at the top right of the
 * conversation. Plain text, whole word (⌥W) or regex (⌥R), with case (⌥C);
 * Enter and ⇧Enter step through matches, scrolling each into view; Escape
 * closes. Opens and closes without animation: it is driven by the keyboard.
 */
export function FindBar({
  rows,
  scrollRef,
  firstRow,
  onReveal,
}: {
  rows: HistoryMessage[]
  scrollRef: RefObject<HTMLDivElement | null>
  /** The first row in view, where a new search starts. */
  firstRow: () => number
  /** Scrolls a row into view. */
  onReveal: (row: number) => void
}) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [opts, setOpts] = useState<FindOptions>({ matchCase: false, wholeWord: false, regex: false })
  const [at, setAt] = useState(0)
  const input = useRef<HTMLInputElement>(null)

  const { re, error } = useMemo(() => findPattern(query, opts), [query, opts])
  const matches = useMemo(() => (open ? findMatches(rows, re) : []), [open, rows, re])
  const index = matches.length ? Math.min(at, matches.length - 1) : -1
  const current = index >= 0 ? matches[index] : undefined

  useCommand('find-in-session', () => {
    // Like an editor: a short selection becomes the search.
    const picked = window.getSelection()?.toString().trim()
    if (picked && picked.length <= 200 && !picked.includes('\n')) setQuery(picked)
    setOpen(true)
    requestAnimationFrame(() => {
      input.current?.focus()
      input.current?.select()
    })
  })

  // A new search starts at the first match in view.
  function search(next: string) {
    setQuery(next)
    const { re: nextRe } = findPattern(next, opts)
    const found = findMatches(rows, nextRe)
    const start = startAt(found, firstRow())
    setAt(start)
    if (found[start]) onReveal(found[start].row)
  }

  function step(delta: number) {
    if (!matches.length) return
    const next = (index + delta + matches.length) % matches.length
    setAt(next)
    onReveal(matches[next].row)
  }

  function toggle(key: keyof FindOptions) {
    setOpts((o) => ({ ...o, [key]: !o[key] }))
    setAt(0)
  }

  function close() {
    setOpen(false)
    paint(null, undefined, undefined)
  }

  // Repaint when the search or the current match changes, and as rows scroll into view or stream in.
  useEffect(() => {
    const root = scrollRef.current
    if (!open || !root) return
    let frame = 0
    const repaint = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => paint(root, re, current))
    }
    repaint()
    root.addEventListener('scroll', repaint, { passive: true })
    const observer = new MutationObserver(repaint)
    observer.observe(root, { childList: true, subtree: true, characterData: true })
    return () => {
      cancelAnimationFrame(frame)
      root.removeEventListener('scroll', repaint)
      observer.disconnect()
    }
  }, [open, re, current, scrollRef])

  useEffect(() => () => paint(null, undefined, undefined), [])

  if (!open) return null
  const status = error ? error : !query ? '' : matches.length ? `${index + 1} of ${matches.length}` : 'No results'

  return (
    <div
      role="search"
      aria-label="Find in this session"
      className="squircle absolute top-2 right-4 z-30 flex items-center gap-1 rounded-lg bg-paper py-1 pr-1 pl-2.5 ring-1 ring-hairline"
    >
      <input
        ref={input}
        value={query}
        onChange={(e) => search(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault()
            step(e.shiftKey ? -1 : 1)
          } else if (e.key === 'Escape') {
            e.preventDefault()
            close()
          } else if (e.altKey && (e.code === 'KeyC' || e.code === 'KeyW' || e.code === 'KeyR')) {
            e.preventDefault()
            toggle(e.code === 'KeyC' ? 'matchCase' : e.code === 'KeyW' ? 'wholeWord' : 'regex')
          }
        }}
        spellCheck={false}
        placeholder="Find"
        aria-label="Find"
        aria-invalid={!!error}
        className={cn('w-48 bg-transparent text-xs outline-none placeholder:text-ink-3', opts.regex && 'font-mono', error && 'text-error')}
      />
      <span aria-live="polite" className={cn('min-w-16 shrink-0 text-right text-2xs tabular', error ? 'text-error' : 'text-ink-3')}>
        {status}
      </span>
      <span aria-hidden className="mx-0.5 h-4 w-px bg-hairline" />
      <Toggle on={opts.matchCase} label="Match case (⌥C)" onClick={() => toggle('matchCase')}>
        Aa
      </Toggle>
      <Toggle on={opts.wholeWord} label="Whole word (⌥W)" onClick={() => toggle('wholeWord')}>
        ab|
      </Toggle>
      <Toggle on={opts.regex} label="Regular expression (⌥R)" onClick={() => toggle('regex')}>
        .*
      </Toggle>
      <span aria-hidden className="mx-0.5 h-4 w-px bg-hairline" />
      <button
        type="button"
        onClick={() => step(-1)}
        disabled={!matches.length}
        aria-label="Previous match (⇧Enter)"
        className="pressable grid size-6 place-items-center rounded-md text-ink-3 hover:bg-paper-2 hover:text-ink disabled:opacity-40"
      >
        <IconUp className="size-3.5" />
      </button>
      <button
        type="button"
        onClick={() => step(1)}
        disabled={!matches.length}
        aria-label="Next match (Enter)"
        className="pressable grid size-6 place-items-center rounded-md text-ink-3 hover:bg-paper-2 hover:text-ink disabled:opacity-40"
      >
        <IconDown className="size-3.5" />
      </button>
      <button
        type="button"
        onClick={close}
        aria-label="Close find (Escape)"
        className="pressable grid size-6 place-items-center rounded-md text-ink-3 hover:bg-paper-2 hover:text-ink"
      >
        <IconClose className="size-3.5" />
      </button>
    </div>
  )
}
