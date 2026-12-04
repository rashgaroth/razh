import { AnimatePresence, motion } from 'motion/react'
import { useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import IconCheck from '~icons/solar/check-circle-bold'
import IconCopy from '~icons/solar/copy-bold-duotone'
import IconLatest from '~icons/solar/alt-arrow-down-linear'
import { tokenizeShell, type ShellKind } from './shell'
import { parseTerminal, type Style } from './ansi'
import { cn } from '@/lib/utils'

const ease = [0.23, 1, 0.32, 1] as const

/** Claude's Bash results lead with "Exit code N" on failure and may end with a CLI note about the shell. */
function splitResult(raw: string) {
  let text = raw
  let exit: number | undefined
  const head = text.match(/^Exit code (\d+)\n?/)
  if (head) {
    exit = Number(head[1])
    text = text.slice(head[0].length)
  }
  let note: string | undefined
  const tail = text.match(/\n?(Shell cwd was reset to .+)$/)
  if (tail) {
    note = tail[1]
    text = text.slice(0, tail.index)
  }
  return { text, exit, note }
}

function css(s: Style): CSSProperties | undefined {
  if (!Object.keys(s).length) return undefined
  const fg = s.inverse ? (s.bg ?? 'var(--term-bg)') : s.fg
  const bg = s.inverse ? (s.fg ?? 'var(--term-fg)') : s.bg
  return {
    color: fg,
    backgroundColor: bg,
    fontWeight: s.bold ? 600 : undefined,
    opacity: s.dim ? 0.6 : undefined,
    fontStyle: s.italic ? 'italic' : undefined,
    textDecoration: s.underline ? 'underline' : undefined,
  }
}

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <button
      type="button"
      aria-label={copied ? 'Copied' : 'Copy output'}
      onClick={() => {
        void navigator.clipboard.writeText(text)
        setCopied(true)
        setTimeout(() => setCopied(false), 1200)
      }}
      className="pressable grid size-6 place-items-center rounded-md text-term-muted transition-colors duration-150 hover:bg-white/8 hover:text-term-fg"
    >
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.span
          key={copied ? 'ok' : 'copy'}
          initial={{ opacity: 0, filter: 'blur(2px)', transform: 'scale(0.85)' }}
          animate={{ opacity: 1, filter: 'blur(0px)', transform: 'scale(1)' }}
          exit={{ opacity: 0, filter: 'blur(2px)', transform: 'scale(0.85)' }}
          transition={{ duration: 0.16, ease }}
        >
          {copied ? <IconCheck className="size-3.5 text-[var(--term-2)]" /> : <IconCopy className="size-3.5" />}
        </motion.span>
      </AnimatePresence>
    </button>
  )
}

/** Command-line colors, zsh-syntax-highlighting style, from the terminal's own ANSI palette. */
const SHELL_CLASS: Record<ShellKind, string | undefined> = {
  command: 'font-medium text-[var(--term-10)]',
  flag: 'text-[var(--term-6)]',
  string: 'text-[var(--term-3)]',
  operator: 'text-[var(--term-13)]',
  variable: 'text-[var(--term-12)]',
  comment: 'italic text-[var(--term-8)]',
  heredoc: 'text-term-fg/70',
  text: undefined,
}

/** A shell command and its captured output, replayed as a terminal would show it. */
export function Terminal({
  command,
  result,
  running: stillRunning,
  fill = false,
}: {
  command: string
  result?: { content: string; is_error: boolean }
  /** A background shell has output before it has finished. */
  running?: boolean
  /** Takes the parent's full height, as a log viewer, instead of capping the output. */
  fill?: boolean
}) {
  const scrollRef = useRef<HTMLDivElement>(null)
  // Follows new output only while the end is in view, so reading back up a log is not yanked down.
  const stick = useRef(true)
  const [away, setAway] = useState(false)
  const { text, exit, note } = splitResult(result?.content ?? '')
  // React Compiler memoizes these; parsing reruns only when the result changes.
  const lines = text ? parseTerminal(text) : []
  const running = stillRunning ?? !result
  const failed = result?.is_error ?? false
  const plain = lines.map((l) => l.map((s) => s.text).join('')).join('\n')

  // Terminals show the tail; long output opens scrolled to its end.
  useLayoutEffect(() => {
    const el = scrollRef.current
    if (el && stick.current) el.scrollTop = el.scrollHeight
  }, [text])

  const toLatest = () => {
    const el = scrollRef.current
    if (!el) return
    stick.current = true
    setAway(false)
    el.scrollTop = el.scrollHeight
  }

  return (
    <div className={cn('squircle overflow-hidden rounded-lg bg-term font-mono text-2xs leading-[1.6] text-term-fg', fill && 'flex h-full flex-col')}>
      {/* The command stays in view while long output scrolls beneath it. */}
      <div
        className={cn(
          'flex max-h-40 shrink-0 gap-2 overflow-auto px-3.5 pt-3 pb-2 break-all whitespace-pre-wrap',
          lines.length > 0 && 'mb-2 border-b border-white/6',
        )}
      >
        <span className="text-[var(--term-2)] select-none" aria-hidden>
          ❯
        </span>
        <span className="text-term-fg">
          {tokenizeShell(command).map((t, i) => (
            <span key={i} className={SHELL_CLASS[t.kind]}>
              {t.text}
            </span>
          ))}
        </span>
      </div>
      <div className={cn('relative', fill && 'min-h-0 flex-1')}>
      <div
        ref={scrollRef}
        onScroll={(e) => {
          const el = e.currentTarget
          stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24
          setAway(!stick.current)
        }}
        className={cn('overflow-auto px-3.5 pb-3', fill ? 'h-full' : 'max-h-80')}
      >
        {lines.map((line, i) => (
          <div key={i} className="min-h-[1.6em] whitespace-pre-wrap break-all text-term-fg/90">
            {line.map((s, j) => (
              <span key={j} style={css(s.style)}>
                {s.text}
              </span>
            ))}
          </div>
        ))}
        {running && <span className="term-cursor mt-0.5 inline-block h-[1.2em] w-[0.6em] translate-y-[0.2em] bg-term-fg/80" aria-label="Running" />}
      </div>
      {away && (
        <button
          type="button"
          onClick={toLatest}
          className="pressable absolute right-2 bottom-2 flex items-center gap-1 rounded-full bg-term-fg/90 px-2 py-0.5 text-2xs font-medium text-term transition-opacity duration-150 hover:bg-term-fg"
        >
          <IconLatest className="size-3" /> Latest
        </button>
      )}
      </div>

      {!running && (
        <div className="flex shrink-0 items-center gap-2 border-t border-white/8 py-1 pr-1.5 pl-3.5 text-term-muted">
          <span className={cn('size-1.5 rounded-full', failed ? 'bg-[var(--term-1)]' : 'bg-[var(--term-2)]')} />
          <span className={cn(failed && 'text-[var(--term-9)]')}>{exit !== undefined ? `exit ${exit}` : failed ? 'failed' : 'exit 0'}</span>
          <span aria-hidden>·</span>
          <span>{lines.length === 1 ? '1 line' : `${lines.length} lines`}</span>
          {note && (
            <>
              <span aria-hidden>·</span>
              <span className="truncate">{note.replace('Shell cwd was reset to ', 'cwd reset to ')}</span>
            </>
          )}
          <span className="ml-auto" />
          {plain && <CopyButton text={plain} />}
        </div>
      )}
    </div>
  )
}
