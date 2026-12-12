import IconPlay from '~icons/solar/play-bold'
import IconStop from '~icons/solar/stop-circle-bold-duotone'
import { actionButton, HoldButton } from '@/components/HoldButton'
import { Segmented } from '@/components/Segmented'
import { api, apiError } from '@/lib/api'
import { cn } from '@/lib/utils'
import { MAX_CONCURRENCY, send, useCall, useQueue, type QueueState } from '../model'

const LIMITS = Array.from({ length: MAX_CONCURRENCY }, (_, i) => ({ value: String(i + 1), label: String(i + 1) }))

/**
 * The agent queue across every workspace, at the foot of the list: what runs,
 * what waits, how many may run at once, and Kill all (held, never a dialog),
 * which stops every agent run and pauses the queue until Resume.
 */
export function QueueBar({ className }: { className?: string }) {
  const queue = useQueue()
  const act = useCall((body: Record<string, unknown>) => api<QueueState>('/api/queue', send('POST', body)))
  const q = queue.data
  if (!q) return null
  const live = q.running + q.waiting

  return (
    <section aria-label="Agent queue" className={cn('space-y-2.5', className)}>
      <div className="flex items-center gap-2 text-2xs">
        <span className="relative grid size-2 place-items-center" aria-hidden>
          {live > 0 && !q.paused && <span className="absolute inset-0 rounded-full bg-running motion-safe:animate-[breathe_2.4s_var(--ease-in-out)_infinite]" />}
          <span className={cn('size-1.5 rounded-full', q.paused ? 'bg-waiting' : live ? 'bg-running' : 'ring-[1.5px] ring-hairline ring-inset')} />
        </span>
        <span className="font-medium text-ink-2">{q.paused ? 'Queue paused' : live ? `${live} of ${q.concurrency} running` : `Agents idle, ${q.concurrency} at once`}</span>
        <span className="ml-auto text-ink-3 tabular">
          {q.queued > 0 && `${q.queued} queued`}
          {q.waiting > 0 && `${q.queued ? ' · ' : ''}${q.waiting} awaiting approval`}
        </span>
      </div>
      <div className="flex items-center gap-2">
        <Segmented
          label="Agents at once"
          value={String(q.concurrency)}
          options={LIMITS}
          onChange={(v) => act.mutate({ action: 'concurrency', concurrency: Number(v) })}
          className="h-8"
        />
        <span className="ml-auto shrink-0 whitespace-nowrap">
          {q.paused ? (
            <button type="button" className={actionButton} onClick={() => act.mutate({ action: 'resume' })} disabled={act.isPending}>
              <IconPlay className="size-3" />
              Resume
            </button>
          ) : (
            <HoldButton label="Kill all" busyLabel="Stopping…" icon={IconStop} busy={act.isPending} onConfirm={() => act.mutate({ action: 'kill' })} />
          )}
        </span>
      </div>
      {act.isError && <p className="text-2xs text-error">{apiError(act.error)}</p>}
    </section>
  )
}
