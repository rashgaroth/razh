import IconPlay from '~icons/solar/play-bold'
import IconSettings from '~icons/solar/tuning-2-bold-duotone'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { apiError } from '@/lib/api'
import { useRunSchedule, type Schedule } from '../model'
import { RunPicker } from './RunPicker'

/** The schedule's controls at the end of the chat header: which run is open, Run now, and its settings. */
export function ScheduleActions({
  schedule: s,
  openRun,
  onOpenRun,
  onSettings,
}: {
  schedule: Schedule
  openRun?: string
  onOpenRun: (sessionId: string) => void
  onSettings: () => void
}) {
  const run = useRunSchedule()
  const failed = run.isError ? apiError(run.error) : undefined

  return (
    <div className="flex shrink-0 items-center gap-1.5">
      {s.runs.length > 0 && <RunPicker runs={s.runs} open={openRun} onOpen={onOpenRun} />}
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            disabled={run.isPending}
            onClick={() => run.mutate(s.id, { onSuccess: (r) => r.sessionId && onOpenRun(r.sessionId) })}
            aria-label={failed ? `Run now. ${failed}` : 'Run now'}
            className="squircle pressable inline-flex h-7 items-center gap-1.5 rounded-full bg-ink px-3 text-2xs font-medium text-paper transition-opacity duration-150 hover:opacity-90 disabled:pointer-events-none disabled:opacity-50"
          >
            <IconPlay className="size-3" aria-hidden />
            {run.isPending ? 'Starting…' : 'Run now'}
          </button>
        </TooltipTrigger>
        <TooltipContent side="bottom">{failed ?? 'Start a run outside its time'}</TooltipContent>
      </Tooltip>
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            onClick={onSettings}
            aria-label="Schedule settings"
            className="squircle pressable grid size-7 place-items-center rounded-md text-ink-3 transition-colors duration-150 hover:bg-paper-2 hover:text-ink"
          >
            <IconSettings className="size-4" />
          </button>
        </TooltipTrigger>
        <TooltipContent side="bottom">Schedule settings</TooltipContent>
      </Tooltip>
    </div>
  )
}
