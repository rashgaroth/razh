import { motion } from 'motion/react'
import IconHistory from '~icons/solar/history-bold-duotone'
import { EmptyState } from '@/components/EmptyState'
import { UnreadDot } from '@/components/UnreadDot'
import { useSeen } from '@/features/sessions/list/unread'
import { timeAgo, usd } from '@/lib/format'
import { cn } from '@/lib/utils'
import { unreadRun, type Run } from '../model'
import { RunState } from '../RunState'

const ease = [0.23, 1, 0.32, 1] as const

/** A reply's opening as plain words: the summary is cut from markdown, whose backticks and bold marks read as noise in two lines. */
const plain = (text: string) => text.replace(/\*\*|`/g, '')

function duration(run: Run) {
  if (!run.endedAt) return undefined
  const s = Math.max(1, Math.round((run.endedAt - run.firedAt) / 1000))
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, '0')}s`
}

/** A schedule's runs, newest first. A run with a session opens its chat on the right. */
export function RunList({ runs, open, onOpen }: { runs: Run[]; open?: string; onOpen: (sessionId: string) => void }) {
  const seen = useSeen()
  if (!runs.length)
    return (
      <EmptyState icon={IconHistory} hue={140} title="No runs yet" className="py-6">
        Run now to try it, or wait for its next time.
      </EmptyState>
    )
  return (
    <ul className="space-y-0.5">
      {runs.map((run, i) => {
        const active = !!run.sessionId && run.sessionId === open
        const meta = [timeAgo(run.firedAt), duration(run), run.costUsd ? usd(run.costUsd) : undefined].filter(Boolean).join(' · ')
        return (
          <motion.li
            key={run.sessionId ?? `skip-${run.firedAt}`}
            initial={{ opacity: 0, transform: 'translateY(4px)' }}
            animate={{ opacity: 1, transform: 'translateY(0px)' }}
            transition={{ duration: 0.16, ease, delay: Math.min(i, 6) * 0.03 }}
          >
            <button
              type="button"
              disabled={!run.sessionId}
              onClick={() => run.sessionId && onOpen(run.sessionId)}
              aria-current={active ? 'true' : undefined}
              className={cn(
                'squircle pressable flex w-full flex-col gap-0.5 rounded-md px-2 py-1.5 text-left transition-colors duration-150 disabled:cursor-default',
                active ? 'bg-paper-3' : 'enabled:hover:bg-paper-2',
              )}
            >
              <span className="flex items-center gap-2">
                <RunState status={run.status} />
                {run.late && <span className="rounded-full bg-paper-2 px-1.5 text-2xs text-ink-3">Late</span>}
                <UnreadDot show={!active && unreadRun(run, seen)} label="Result not read" />
                <span className="ml-auto text-2xs text-ink-3 tabular">{meta}</span>
              </span>
              {run.summary && <span className="line-clamp-2 text-xs text-ink-2">{plain(run.summary)}</span>}
            </button>
          </motion.li>
        )
      })}
    </ul>
  )
}
