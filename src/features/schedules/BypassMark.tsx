import IconBypass from '~icons/solar/danger-triangle-bold'
import { cn } from '@/lib/utils'

/** Marks a schedule that runs in Bypass: a red triangle and the word, never color alone. */
export function BypassMark({ onInk, className }: { onInk?: boolean; className?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-1 text-2xs font-medium', onInk ? 'text-paper' : 'text-error', className)}>
      <IconBypass className={cn('size-3', onInk && 'text-error')} aria-hidden />
      Bypass
    </span>
  )
}
