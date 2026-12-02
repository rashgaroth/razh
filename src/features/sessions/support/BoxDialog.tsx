import type { ComponentType, ReactNode } from 'react'
import IconClose from '~icons/solar/close-circle-bold-duotone'
import { hueStyle } from './hue'
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'

/**
 * A context box opened full size: the same header as its box (icon, title,
 * quiet meta, end slot) over a scrolling body. Grows from the center like
 * every modal; Escape and the backdrop close it.
 */
export function BoxDialog({
  open,
  onOpenChange,
  icon: Icon,
  hue,
  title,
  meta,
  end,
  children,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  icon: ComponentType<{ className?: string }>
  hue: number
  title: string
  meta?: ReactNode
  end?: ReactNode
  children: ReactNode
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton={false}
        className="squircle flex max-h-[85vh] flex-col gap-0 overflow-hidden rounded-xl border-hairline bg-paper p-0 shadow-none duration-200 sm:max-w-2xl"
      >
        <header className="flex shrink-0 items-center gap-2 border-b border-hairline py-2.5 pr-2.5 pl-4">
          <span className="box-icon grid shrink-0" style={hueStyle(hue)}>
            <Icon className="size-4" />
          </span>
          <DialogTitle className="shrink-0 text-sm font-medium">{title}</DialogTitle>
          <DialogDescription className="min-w-0 flex-1 truncate text-xs text-ink-3">{meta}</DialogDescription>
          {end && <span className="flex shrink-0 items-center gap-1">{end}</span>}
          <DialogClose className="pressable grid size-7 shrink-0 place-items-center rounded-md text-ink-3 transition-colors duration-150 hover:bg-paper-2 hover:text-ink">
            <IconClose className="size-4" aria-hidden />
            <span className="sr-only">Close</span>
          </DialogClose>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
      </DialogContent>
    </Dialog>
  )
}
