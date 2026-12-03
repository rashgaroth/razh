import IconCheck from '~icons/solar/check-circle-bold'
import { cn } from '@/lib/utils'
import { RUN_STATE, type RunState as State } from './model'

const DOT: Record<string, string> = { running: 'bg-running', waiting: 'bg-waiting', error: 'bg-error', quiet: 'ring-[1.5px] ring-inset ring-hairline' }

/** A run's state as a glyph and a word; only work in progress breathes. */
export function RunState({ status, onInk, className }: { status: State; onInk?: boolean; className?: string }) {
  const s = RUN_STATE[status]
  const live = status === 'running' || status === 'waiting'
  return (
    <span className={cn('inline-flex items-center gap-1.5 text-2xs', onInk ? 'text-paper/75' : 'text-ink-2', className)}>
      {s.tone === 'done' ? (
        <IconCheck className={cn('size-3', onInk ? 'text-paper/70' : 'text-ink-3')} aria-hidden />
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
