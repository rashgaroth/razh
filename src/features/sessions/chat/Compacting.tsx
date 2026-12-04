import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useRef, useState } from 'react'
import IconCheck from '~icons/solar/check-circle-bold'
import IconClose from '~icons/solar/close-circle-bold'
import IconFailed from '~icons/solar/danger-triangle-bold'
import { ProviderIcon } from '@/components/ProviderIcon'
import { compact } from '@/lib/format'
import { cn } from '@/lib/utils'
import type { Compaction } from '@/lib/ws'
import { clock, compactProgress, expectedMs } from './compaction'

const ease = [0.23, 1, 0.32, 1] as const
/** How long a finished compaction stays before it leaves on its own. */
const DONE_MS = 3600
const RING = 2 * Math.PI * 13

/**
 * Claude compacting the conversation, floating above the composer: a ring
 * around the turning Claude mark and a bar under the text fill along an
 * estimated curve (the CLI reports no progress), with a light gliding through
 * the filled part. Elapsed time ticks on the right. When it ends the bar runs
 * to the end, the mark turns into a check, and the sizes before and after
 * show; a failure turns red and stays until dismissed.
 */
export function Compacting({ compaction: c, tokens, onDismiss }: { compaction?: Compaction; tokens?: number; onDismiss: () => void }) {
  return (
    <AnimatePresence>
      {c && (
        <motion.div
          key="compacting"
          initial={{ opacity: 0, transform: 'translateY(10px) scale(0.97)', filter: 'blur(4px)' }}
          animate={{ opacity: 1, transform: 'translateY(0px) scale(1)', filter: 'blur(0px)' }}
          exit={{ opacity: 0, transform: 'translateY(6px) scale(0.98)', filter: 'blur(2px)', transition: { duration: 0.16 } }}
          transition={{ duration: 0.26, ease }}
          className="pointer-events-auto w-[min(30rem,100%)]"
        >
          <Card c={c} tokens={tokens} onDismiss={onDismiss} />
        </motion.div>
      )}
    </AnimatePresence>
  )
}

function Card({ c, tokens, onDismiss }: { c: Compaction; tokens?: number; onDismiss: () => void }) {
  const fill = useRef<HTMLDivElement>(null)
  const head = useRef<HTMLDivElement>(null)
  const ring = useRef<SVGCircleElement>(null)
  const [start] = useState(() => c.since ?? Date.now())
  const [now, setNow] = useState(() => Date.now())
  const running = c.state === 'running'

  // Progress is painted straight onto the elements every frame, so the bar glides without re-rendering React.
  function paint(p: number) {
    if (fill.current) fill.current.style.clipPath = `inset(0 ${(1 - p) * 100}% 0 0 round 999px)`
    if (head.current) head.current.style.transform = `translateX(${p * 100}%)`
    if (ring.current) ring.current.style.strokeDashoffset = String(RING * (1 - p))
  }

  useEffect(() => {
    if (!running) return
    const expected = expectedMs(tokens)
    let frame = 0
    const tick = () => {
      paint(compactProgress(Date.now() - start, expected))
      frame = requestAnimationFrame(tick)
    }
    tick()
    const clockTimer = setInterval(() => setNow(Date.now()), 1000)
    return () => {
      cancelAnimationFrame(frame)
      clearInterval(clockTimer)
    }
  }, [running, start, tokens])

  // Done: run to the end (the transition classes take over from the frame loop), then leave.
  useEffect(() => {
    if (c.state !== 'done') return
    const raf = requestAnimationFrame(() => paint(1))
    const t = setTimeout(onDismiss, DONE_MS)
    return () => {
      cancelAnimationFrame(raf)
      clearTimeout(t)
    }
  }, [c.state, onDismiss])

  const took = c.durationMs ?? now - start
  const title = running ? 'Compacting conversation' : c.state === 'done' ? 'Conversation compacted' : 'Compaction failed'
  const detail = running
    ? `Summarizing ${tokens ? `${compact(tokens)} tokens` : 'the conversation'}${c.trigger === 'auto' ? ' · started on its own near the limit' : ''}`
    : c.state === 'done'
      ? c.preTokens && c.postTokens
        ? `${compact(c.preTokens)} → ${compact(c.postTokens)} tokens · ${clock(took)}`
        : `Done in ${clock(took)}`
      : (c.error ?? 'Claude Code could not compact this conversation.')
  const tone = running ? 'ink' : c.state === 'done' ? 'running' : 'error'
  const glide = !running && 'transition-[clip-path,transform,stroke-dashoffset] duration-500 ease-[var(--ease-out)]'

  return (
    <div
      role="status"
      aria-live="polite"
      aria-label={running ? 'Compacting the conversation' : title}
      className={cn(
        'squircle relative overflow-hidden rounded-xl bg-paper px-3 pt-2.5 pb-3 ring-1 ring-inset transition-[box-shadow] duration-200',
        tone === 'error' ? 'ring-error/45' : tone === 'running' ? 'ring-running/40' : 'ring-hairline',
      )}
    >
      <div className="flex items-center gap-2.5">
        {/* The mark inside a ring that fills with the bar. */}
        <span className="relative grid size-8 shrink-0 place-items-center">
          <svg viewBox="0 0 32 32" className="absolute inset-0 -rotate-90" aria-hidden>
            <circle cx="16" cy="16" r="13" fill="none" strokeWidth="2.5" className="stroke-hairline" />
            <circle
              ref={ring}
              cx="16"
              cy="16"
              r="13"
              fill="none"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeDasharray={RING}
              strokeDashoffset={RING}
              className={cn(glide, tone === 'error' ? 'stroke-error' : tone === 'running' ? 'stroke-running' : 'stroke-ink')}
            />
          </svg>
          <AnimatePresence mode="popLayout" initial={false}>
            <motion.span
              key={c.state}
              initial={{ opacity: 0, filter: 'blur(3px)', transform: 'scale(0.8)' }}
              animate={{ opacity: 1, filter: 'blur(0px)', transform: 'scale(1)' }}
              exit={{ opacity: 0, filter: 'blur(3px)', transform: 'scale(0.8)', transition: { duration: 0.12 } }}
              transition={{ duration: 0.22, ease }}
              className="grid"
              aria-hidden
            >
              {running ? (
                <span className="mark-claude grid size-3.5 place-items-center">
                  <ProviderIcon provider="claude" className="size-3.5" />
                </span>
              ) : c.state === 'done' ? (
                <IconCheck className="size-4 text-running" />
              ) : (
                <IconFailed className="size-3.5 text-error" />
              )}
            </motion.span>
          </AnimatePresence>
        </span>

        <span className="min-w-0 flex-1">
          <AnimatePresence mode="popLayout" initial={false}>
            <motion.span
              key={title}
              initial={{ opacity: 0, filter: 'blur(2px)', transform: 'translateY(3px)' }}
              animate={{ opacity: 1, filter: 'blur(0px)', transform: 'translateY(0px)' }}
              exit={{ opacity: 0, filter: 'blur(2px)', transform: 'translateY(-3px)', transition: { duration: 0.1 } }}
              transition={{ duration: 0.18, ease }}
              className="block truncate text-xs font-medium text-ink"
            >
              {title}
            </motion.span>
          </AnimatePresence>
          <span className={cn('block truncate text-2xs tabular', c.state === 'failed' ? 'text-error' : 'text-ink-3')}>{detail}</span>
        </span>

        {running && <span className="shrink-0 text-2xs text-ink-3 tabular" aria-hidden>{clock(now - start)}</span>}
        {c.state === 'failed' && (
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Dismiss"
            className="pressable grid size-6 shrink-0 place-items-center rounded-full text-ink-3 transition-colors duration-150 hover:bg-paper-2 hover:text-ink"
          >
            <IconClose className="size-3.5" />
          </button>
        )}
      </div>

      {/* The bar: a hairline track, the fill revealed by clip-path, a light gliding inside it, and a soft head. */}
      <div aria-hidden className="relative mt-2.5 h-1 rounded-full bg-paper-3">
        <div
          ref={fill}
          className={cn('absolute inset-0 overflow-hidden rounded-full', glide, tone === 'error' ? 'bg-error' : tone === 'running' ? 'bg-running' : 'bg-ink')}
          style={{ clipPath: 'inset(0 100% 0 0 round 999px)' }}
        >
          {running && <span className="compact-glide absolute inset-y-0 left-0 w-1/3 bg-linear-to-r from-transparent via-paper/55 to-transparent" />}
        </div>
        {running && (
          <div ref={head} className="absolute inset-0" style={{ transform: 'translateX(0%)' }}>
            <span className="absolute top-1/2 -left-1 size-2 -translate-y-1/2 rounded-full bg-ink/40 blur-[3px]" />
          </div>
        )}
      </div>
    </div>
  )
}
