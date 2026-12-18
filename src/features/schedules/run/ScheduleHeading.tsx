import { projectName, timeAgo } from '@/lib/format'
import { BypassMark } from '../BypassMark'
import { describeCron } from '../detail/recurrence'
import type { Schedule } from '../model'

/** When a schedule runs and where, as one line a person reads: "Every day at 09:00, next in 15h · in mager-ai". */
export function whenLine(s: Schedule) {
  const next = s.enabled ? s.next[0] : undefined
  return `${describeCron(s.cron)}${next ? `, next ${timeAgo(next)}` : ''} · in ${projectName(s.cwd)}`
}

/** A schedule's name and when it runs, in the place a chat's title sits. */
export function ScheduleHeading({ schedule: s }: { schedule: Schedule }) {
  return (
    <div className="min-w-0 flex-1">
      <h2 className="flex min-w-0 items-center gap-2 text-base font-semibold">
        <span className="truncate">{s.name}</span>
        {!s.enabled && <span className="shrink-0 rounded-full bg-paper-2 px-2 py-0.5 text-2xs font-medium text-ink-2">Paused</span>}
      </h2>
      <p className="flex min-w-0 items-center gap-2 text-2xs text-ink-3">
        <span className="truncate">
          {whenLine(s)}
        </span>
        {s.permissionMode === 'bypassPermissions' && <BypassMark className="shrink-0" />}
      </p>
    </div>
  )
}
