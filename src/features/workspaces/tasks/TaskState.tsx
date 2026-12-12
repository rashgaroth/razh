import IconCheck from '~icons/solar/check-circle-bold'
import IconEye from '~icons/solar/eye-bold-duotone'
import { cn } from '@/lib/utils'
import { STATUS, type ItemStatus } from '../model'

const DOT: Record<string, string> = { running: 'bg-running', waiting: 'bg-waiting', error: 'bg-error', quiet: 'ring-[1.5px] ring-inset ring-hairline' }

/** A task's status as a glyph and a word; only work in progress breathes. */
export function TaskState({ status, className }: { status: ItemStatus; className?: string }) {
  const s = STATUS[status]
  const live = status === 'running' || status === 'waiting'
  return (
    <span className={cn('inline-flex shrink-0 items-center gap-1.5 text-2xs text-ink-2', className)}>
      {s.tone === 'done' ? (
        <IconCheck className="size-3 text-ink-3" aria-hidden />
      ) : s.tone === 'review' ? (
        <IconEye className="size-3 text-ink-2" aria-hidden />
      ) : (
        <span className="relative grid size-2 place-items-center" aria-hidden>
          {live && <span className={cn('absolute inset-0 rounded-full motion-safe:animate-[breathe_2.4s_var(--ease-in-out)_infinite]', DOT[s.tone])} />}
          <span className={cn('size-1.5 rounded-full', DOT[s.tone])} />
        </span>
      )}
      {s.label}
    </span>
  )
}
