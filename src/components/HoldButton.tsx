import type { ComponentType } from 'react'
import IconTrash from '~icons/solar/trash-bin-trash-bold-duotone'
import { useHold } from '@/hooks/useHold'
import { cn } from '@/lib/utils'

/** The quiet paper button pages use for inline actions (Re-connect, Run now). */
export const actionButton =
  'squircle pressable inline-flex h-8 items-center gap-1.5 rounded-md bg-paper-2 px-3 text-xs font-medium transition-colors duration-150 hover:bg-paper-3 disabled:pointer-events-none disabled:opacity-50'

/** A destructive action confirmed by holding, never a dialog. */
export function HoldButton({
  label,
  busyLabel,
  busy,
  disabled,
  icon: Icon = IconTrash,
  onConfirm,
}: {
  label: string
  busyLabel: string
  busy?: boolean
  disabled?: boolean
  /** A trash can unless the action is not a delete (Kill all). */
  icon?: ComponentType<{ className?: string }>
  onConfirm: () => void
}) {
  const { holding, handlers, fill } = useHold(onConfirm)
  return (
    <button type="button" disabled={disabled || busy} {...handlers} className={cn(actionButton, 'relative overflow-hidden text-error hover:bg-error/10')}>
      <span aria-hidden className="absolute inset-0 bg-error/18" style={fill} />
      <Icon className="relative size-3.5" />
      <span className="relative">{busy ? busyLabel : holding ? 'Keep holding…' : label}</span>
    </button>
  )
}
