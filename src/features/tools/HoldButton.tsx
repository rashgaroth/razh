import IconTrash from '~icons/solar/trash-bin-trash-bold-duotone'
import { useHold } from '@/hooks/useHold'
import { cn } from '@/lib/utils'
import { actionButton } from './actions'

/** A destructive action confirmed by holding, never a dialog. */
export function HoldButton({ label, busyLabel, busy, disabled, onConfirm }: { label: string; busyLabel: string; busy?: boolean; disabled?: boolean; onConfirm: () => void }) {
  const { holding, handlers, fill } = useHold(onConfirm)
  return (
    <button type="button" disabled={disabled || busy} {...handlers} className={cn(actionButton, 'relative overflow-hidden text-error hover:bg-error/10')}>
      <span aria-hidden className="absolute inset-0 bg-error/18" style={fill} />
      <IconTrash className="relative size-3.5" />
      <span className="relative">{busy ? busyLabel : holding ? 'Keep holding…' : label}</span>
    </button>
  )
}
