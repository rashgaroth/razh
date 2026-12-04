import { AnimatePresence, motion } from 'motion/react'
import IconClose from '~icons/solar/close-circle-bold'
import { Rings } from '@/components/Rings'
import { compact } from '@/lib/format'
import type { Provider } from '@/lib/types'
import { cn } from '@/lib/utils'
import type { FillLevel } from './contextFill'

const ease = [0.23, 1, 0.32, 1] as const

const COPY: Record<Provider, Record<FillLevel, string>> = {
  claude: {
    warn: 'Compact at a good stopping point.',
    full: 'Claude is close to forgetting early turns. Compact or clear now.',
  },
  codex: {
    warn: 'Codex compacts on its own near the limit.',
    full: 'Nearly full. Start a new thread for a fresh context.',
  },
}

/** Per level: the edge, the wash behind the gauge, the fill line, and the action button. */
const TONE: Record<FillLevel, { ring: string; wash: string; line: string; action: string }> = {
  warn: {
    ring: 'ring-waiting/45',
    wash: 'from-waiting/16 via-waiting/5',
    line: 'bg-waiting',
    action: 'bg-waiting text-ink hover:bg-waiting/85',
  },
  full: {
    ring: 'ring-error/50',
    wash: 'from-error/16 via-error/5',
    line: 'bg-error',
    action: 'bg-error text-badge-fg hover:bg-error/85',
  },
}

/**
 * A floating pill above the composer once the context window passes 60%
 * (amber) and 80% (red): a gauge, how full it is, what to do, and Compact for
 * Claude. It enters with a short rise and a light sweep across it, sweeping
 * again when it turns red; the red gauge breathes. Dismissible per level.
 */
export function ContextWarning({
  level,
  percent,
  used,
  size,
  provider,
  canCompact,
  onCompact,
  onDismiss,
}: {
  level?: FillLevel
  percent: number
  used: number
  size: number
  provider: Provider
  canCompact: boolean
  onCompact?: () => void
  onDismiss: () => void
}) {
  return (
    <AnimatePresence>
        {level && (
          <motion.div
            key="context-warning"
            role="status"
            aria-live="polite"
            initial={{ opacity: 0, transform: 'translateY(10px) scale(0.97)', filter: 'blur(4px)' }}
            animate={{ opacity: 1, transform: 'translateY(0px) scale(1)', filter: 'blur(0px)' }}
            exit={{ opacity: 0, transform: 'translateY(6px) scale(0.98)', filter: 'blur(2px)', transition: { duration: 0.14 } }}
            transition={{ duration: 0.24, ease }}
            className={cn(
              'squircle pointer-events-auto relative flex max-w-[72ch] min-w-0 items-center gap-2.5 overflow-hidden rounded-full bg-paper py-1.5 pr-1.5 pl-2 ring-1 ring-inset transition-[box-shadow] duration-200',
              TONE[level].ring,
            )}
          >
            {/* The level's wash, strongest behind the gauge and gone by the actions. */}
            <span aria-hidden className={cn('absolute inset-0 bg-linear-to-r to-transparent transition-colors duration-200', TONE[level].wash)} />
            {/* One light sweep on arrival and on turning red; keyed by level so it plays once per change. */}
            <motion.span
              key={level}
              aria-hidden
              initial={{ transform: 'translateX(-120%) skewX(-20deg)' }}
              animate={{ transform: 'translateX(420%) skewX(-20deg)' }}
              transition={{ duration: 0.9, ease: [0.77, 0, 0.175, 1], delay: 0.12 }}
              className="pointer-events-none absolute inset-y-0 left-0 w-1/4 bg-linear-to-r from-transparent via-paper/80 to-transparent"
            />
            {/* How full, as a hairline along the bottom edge. */}
            <span aria-hidden className="absolute inset-x-4 bottom-0 h-px bg-hairline">
              <span
                className={cn('absolute inset-y-0 left-0 w-full origin-left transition-transform duration-500 ease-out', TONE[level].line)}
                style={{ transform: `scaleX(${percent / 100})` }}
              />
            </span>

            <span className="relative grid place-items-center">
              {level === 'full' && (
                <span aria-hidden className="absolute -inset-1 rounded-full bg-error/25 motion-safe:animate-[breathe_2.4s_var(--ease-in-out)_infinite]" />
              )}
              <Rings values={[percent]} size={22} stroke={3} />
            </span>

            <span className="relative min-w-0">
              <span className="block truncate text-xs font-medium text-ink">
                Context <span className="tabular">{Math.round(percent)}%</span> full
                <span className="font-normal text-ink-3">
                  {' · '}
                  <span className="tabular">{compact(Math.max(0, size - used))}</span> tokens left
                </span>
              </span>
              <span className="block truncate text-2xs text-ink-2">{COPY[provider][level]}</span>
            </span>

            <span className="relative ml-1 flex shrink-0 items-center gap-0.5">
              {onCompact && (
                <button
                  type="button"
                  onClick={onCompact}
                  disabled={!canCompact}
                  className={cn(
                    'squircle pressable h-6 rounded-full px-2.5 text-2xs font-semibold transition-[background-color,opacity] duration-150 disabled:opacity-40',
                    TONE[level].action,
                  )}
                >
                  Compact
                </button>
              )}
              <button
                type="button"
                onClick={onDismiss}
                aria-label="Dismiss context warning"
                className="pressable grid size-6 place-items-center rounded-full text-ink-3 transition-colors duration-150 hover:bg-paper-2 hover:text-ink"
              >
                <IconClose className="size-3.5" />
              </button>
            </span>
          </motion.div>
        )}
    </AnimatePresence>
  )
}
