import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useRef, useState, type ComponentType } from 'react'
import IconPassed from '~icons/solar/check-circle-bold'
import IconQueued from '~icons/solar/clock-circle-bold'
import IconFailed from '~icons/solar/close-circle-bold'
import IconSkipped from '~icons/solar/minus-circle-bold'
import IconCancelled from '~icons/solar/forbidden-circle-bold'
import IconRunning from '~icons/solar/refresh-circle-bold'
import IconRerun from '~icons/solar/restart-bold-duotone'
import IconCancel from '~icons/solar/stop-circle-bold-duotone'
import IconOpen from '~icons/solar/square-top-down-bold-duotone'
import IconRocket from '~icons/solar/rocket-2-bold-duotone'
import { EmptyState } from '@/components/EmptyState'
import { timeAgo } from '@/lib/format'
import { cn } from '@/lib/utils'
import { gitError, isActive, useRun, useRunAction, useRunLog, useRuns, type GitStatus, type Job, type Run, type RunActionName, type RunStatus } from './model'

const ease = [0.23, 1, 0.32, 1] as const

type State = { label: string; icon: ComponentType<{ className?: string }>; className: string; spin?: boolean }

/** A run, job or step's state in words, with its glyph. Color only ever comes with the word. */
function stateOf(r: { status: RunStatus; conclusion: string }): State {
  if (r.status === 'in_progress') return { label: 'Running', icon: IconRunning, className: 'text-running', spin: true }
  if (r.status !== 'completed') return { label: 'Queued', icon: IconQueued, className: 'text-waiting' }
  switch (r.conclusion) {
    case 'success':
      return { label: 'Passed', icon: IconPassed, className: 'text-running' }
    case 'failure':
    case 'timed_out':
    case 'startup_failure':
      return { label: r.conclusion === 'timed_out' ? 'Timed out' : 'Failed', icon: IconFailed, className: 'text-error' }
    case 'cancelled':
      return { label: 'Cancelled', icon: IconCancelled, className: 'text-ink-3' }
    case 'action_required':
      return { label: 'Needs approval', icon: IconQueued, className: 'text-waiting' }
    default:
      return { label: 'Skipped', icon: IconSkipped, className: 'text-ink-3' }
  }
}

const failed = (r: { status: RunStatus; conclusion: string }) => stateOf(r).className === 'text-error'

function duration(from?: string, to?: string) {
  const start = from ? Date.parse(from) : NaN
  if (Number.isNaN(start)) return ''
  const s = Math.max(0, Math.round(((to ? Date.parse(to) : Date.now()) - start) / 1000))
  return s < 60 ? `${s}s` : s < 3600 ? `${Math.floor(s / 60)}m ${s % 60}s` : `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`
}

function Glyph({ state, className }: { state: State; className?: string }) {
  const Icon = state.icon
  return <Icon aria-hidden className={cn('shrink-0', state.className, state.spin && 'motion-safe:animate-spin', className)} />
}

/**
 * GitHub Actions runs for the branch, newest first, through the user's own
 * `gh` login. A row opens its jobs; failed jobs show the end of their failed
 * steps' logs. Re-run, Cancel and Open on GitHub sit in the opened row.
 */
export function ActionsTab({ repo, status, live }: { repo: string; status?: GitStatus; live: boolean }) {
  const [all, setAll] = useState(false)
  const branch = all || !status?.branch ? undefined : status.branch
  const runs = useRuns(repo, branch, live && 30_000)
  const [openId, setOpenId] = useState<number>()

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto pt-2 pb-3">
      <div className="flex items-center gap-2 px-4 py-1.5 text-2xs text-ink-3">
        <span className="min-w-0 flex-1 truncate">
          {branch ? (
            <>
              Runs on <span className="font-mono text-ink-2">{branch}</span>
            </>
          ) : (
            'Runs on every branch'
          )}
        </span>
        {status?.branch && (
          <button type="button" onClick={() => setAll((v) => !v)} className="pressable shrink-0 font-medium transition-colors duration-150 hover:text-ink">
            {all ? 'This branch' : 'All branches'}
          </button>
        )}
      </div>
      {runs.isPending ? (
        <div className="mx-3 space-y-1">
          {[0, 1, 2].map((i) => (
            <div key={i} className="squircle h-12 rounded-md bg-paper-2/60" />
          ))}
        </div>
      ) : runs.isError ? (
        <Problem message={gitError(runs.error) ?? ''} />
      ) : runs.data.length === 0 ? (
        <EmptyState icon={IconRocket} hue={280} title="No workflow runs">
          {branch ? (
            <>
              Nothing has run on <span className="font-mono text-ink-2">{branch}</span>.
            </>
          ) : (
            'GitHub Actions runs show here once a workflow fires.'
          )}
        </EmptyState>
      ) : (
        <ul className="space-y-1">
          {runs.data.map((r) => (
            <RunRow key={r.databaseId} repo={repo} run={r} open={openId === r.databaseId} onToggle={() => setOpenId(openId === r.databaseId ? undefined : r.databaseId)} />
          ))}
        </ul>
      )}
    </div>
  )
}

export function Problem({ message }: { message: string }) {
  const auth = /auth|login|token|credentials|401|403/i.test(message)
  return (
    <div className="px-4 py-3">
      <p className="text-xs whitespace-pre-line text-ink-2">{message}</p>
      {auth && (
        <p className="mt-1 text-2xs text-ink-3">
          Run <span className="font-mono">gh auth login</span> in a terminal, then come back.
        </p>
      )}
    </div>
  )
}

function RunRow({ repo, run, open, onToggle }: { repo: string; run: Run; open: boolean; onToggle: () => void }) {
  const state = stateOf(run)
  const meta = [`#${run.number}`, run.event, duration(run.startedAt, isActive(run) ? undefined : run.updatedAt), timeAgo(Date.parse(run.createdAt))].filter(Boolean)
  return (
    <li>
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className={cn(
          'squircle pressable mx-2 flex w-[calc(100%-1rem)] items-start gap-2.5 rounded-md px-2 py-1.5 text-left transition-colors duration-150 hover:bg-paper-2',
          open && 'bg-paper-2',
        )}
      >
        <Glyph state={state} className="mt-0.5 size-4" />
        <span className="min-w-0 flex-1">
          <span className="flex items-baseline gap-1.5">
            <span className="min-w-0 truncate text-xs font-medium">{run.workflowName || run.name}</span>
            <span className={cn('shrink-0 text-2xs font-medium', state.className)}>{state.label}</span>
          </span>
          <span className="block truncate text-2xs text-ink-2">{run.displayTitle}</span>
          <span className="block truncate text-2xs text-ink-3 tabular">{meta.join(' · ')}</span>
        </span>
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.22, ease }}
            className="overflow-hidden"
          >
            <RunDetailView repo={repo} run={run} />
          </motion.div>
        )}
      </AnimatePresence>
    </li>
  )
}

function RunDetailView({ repo, run }: { repo: string; run: Run }) {
  const detail = useRun(repo, run.databaseId)
  const act = useRunAction(repo)
  const d = detail.data
  const live = d ? isActive(d) : isActive(run)
  const anyFailed = !!d && !live && d.jobs.some(failed)
  const log = useRunLog(repo, run.databaseId, anyFailed)
  const busy = act.isPending ? act.variables.action : undefined

  const button = (action: RunActionName, label: string, Icon: ComponentType<{ className?: string }>) => (
    <button
      type="button"
      disabled={act.isPending}
      onClick={() => act.mutate({ id: run.databaseId, action })}
      className="squircle pressable flex h-7 items-center gap-1.5 rounded-md bg-paper px-2 text-2xs font-medium ring-1 ring-hairline transition-colors duration-150 ring-inset hover:bg-paper-3 disabled:opacity-60"
    >
      <Icon className={cn('size-3.5 text-ink-3', busy === action && 'motion-safe:animate-spin')} />
      {label}
    </button>
  )

  return (
    <div className="space-y-2 px-4 pt-1.5 pb-2">
      <div className="flex flex-wrap gap-1.5">
        {live ? button('cancel', 'Cancel', IconCancel) : failed(run) && button('rerun-failed', 'Re-run failed jobs', IconRerun)}
        {!live && button('rerun', 'Re-run all', IconRerun)}
        <a
          href={run.url}
          target="_blank"
          rel="noopener noreferrer"
          className="squircle pressable flex h-7 items-center gap-1.5 rounded-md bg-paper px-2 text-2xs font-medium ring-1 ring-hairline transition-colors duration-150 ring-inset hover:bg-paper-3"
        >
          <IconOpen className="size-3.5 text-ink-3" />
          Open on GitHub
        </a>
      </div>
      {act.isError && <p className="text-2xs whitespace-pre-line text-error">{gitError(act.error)}</p>}
      {detail.isError && <p className="text-2xs whitespace-pre-line text-error">{gitError(detail.error)}</p>}
      {detail.isPending && <div className="squircle h-10 rounded-md bg-paper-3/60" />}
      {d && (
        <ul className="space-y-1.5">
          {d.jobs.map((j) => (
            <JobRow key={j.databaseId} job={j} log={log.data?.steps.filter((s) => s.job === j.name)} logPending={log.isPending && anyFailed} />
          ))}
        </ul>
      )}
      {anyFailed && log.data && log.data.steps.length === 0 && <p className="text-2xs text-ink-3">Log expired or the job never started.</p>}
      {log.isError && <p className="text-2xs text-error">{gitError(log.error)}</p>}
    </div>
  )
}

function JobRow({ job, log, logPending }: { job: Job; log?: { step: string; lines: string[]; cut: number }[]; logPending: boolean }) {
  const state = stateOf(job)
  const bad = failed(job)
  const steps = bad ? job.steps.filter(failed) : []
  return (
    <li>
      <div className="flex items-center gap-2">
        <Glyph state={state} className="size-3.5" />
        <span className="min-w-0 flex-1 truncate text-xs">{job.name}</span>
        <span className="shrink-0 text-2xs text-ink-3 tabular">{duration(job.startedAt, job.completedAt || undefined)}</span>
      </div>
      {bad && (
        <div className="mt-1 space-y-1.5 pl-5.5">
          {steps.map((s) => (
            <p key={s.number} className="text-2xs text-ink-2">
              <span className="text-error">Failed at</span> {s.name}
            </p>
          ))}
          {logPending && <div className="squircle h-16 rounded-md bg-term/80" />}
          {log?.map((l) => <LogWell key={l.step} step={l.step} lines={l.lines} cut={l.cut} />)}
        </div>
      )}
    </li>
  )
}

/** The end of a failed step's log in the terminal well, scrolled to its last line. */
function LogWell({ step, lines, cut }: { step: string; lines: string[]; cut: number }) {
  const ref = useRef<HTMLPreElement>(null)
  useEffect(() => {
    if (ref.current) ref.current.scrollTop = ref.current.scrollHeight
  }, [lines])
  return (
    <figure className="squircle overflow-hidden rounded-md bg-term">
      <figcaption className="flex items-center gap-2 px-2.5 pt-1.5 font-mono text-2xs text-term-muted">
        <span className="min-w-0 flex-1 truncate">{step}</span>
        {cut > 0 && <span className="shrink-0 tabular">last {lines.length} lines</span>}
      </figcaption>
      <pre ref={ref} className="max-h-64 overflow-auto px-2.5 pt-1 pb-2 font-mono text-2xs leading-relaxed whitespace-pre-wrap text-term-fg">
        {lines.map((line, i) => (
          <span key={i} className={cn('block', /^error:/.test(line) && 'text-[var(--term-9)]')}>
            {line || ' '}
          </span>
        ))}
      </pre>
    </figure>
  )
}
