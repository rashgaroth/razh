import { useRef, useState } from 'react'
import IconActions from '~icons/solar/widget-bold-duotone'
import IconClear from '~icons/solar/broom-bold-duotone'
import IconCompact from '~icons/solar/minimize-square-bold-duotone'
import IconReset from '~icons/solar/history-2-bold-duotone'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { cn } from '@/lib/utils'

const item = 'items-start gap-2.5 rounded-md py-1.5 pr-2.5 pl-2 focus:bg-paper-2'

function Action({ icon: Icon, title, detail, command }: { icon: typeof IconClear; title: string; detail: string; command: string }) {
  return (
    <>
      <Icon className="mt-0.5 size-4 text-ink-3" aria-hidden />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="text-xs font-medium">{title}</span>
        <span className="text-2xs text-ink-3">{detail}</span>
      </span>
      <span className="mt-0.5 font-mono text-2xs text-ink-3">{command}</span>
    </>
  )
}

/**
 * Compact and Clear beside the send button. Opens on hover for the mouse and
 * on click or Enter for the keyboard; a short close delay lets the pointer
 * cross the gap into the menu.
 */
export function SessionActions({
  canCompact,
  canReset,
  onCompact,
  onClear,
  onReset,
}: {
  canCompact: boolean
  canReset: boolean
  onCompact: () => void
  onClear: () => void
  onReset: () => void
}) {
  const [open, setOpen] = useState(false)
  const closing = useRef<ReturnType<typeof setTimeout>>(undefined)
  const hold = () => clearTimeout(closing.current)
  const release = (e: React.PointerEvent) => {
    if (e.pointerType !== 'mouse') return
    hold()
    closing.current = setTimeout(() => setOpen(false), 160)
  }

  return (
    <DropdownMenu open={open} onOpenChange={setOpen} modal={false}>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label="Session actions"
          onPointerEnter={(e) => {
            if (e.pointerType !== 'mouse') return
            hold()
            setOpen(true)
          }}
          onPointerLeave={release}
          className={cn(
            'squircle pressable grid size-7 shrink-0 place-items-center rounded-md transition-colors duration-150 hover:bg-paper-3 hover:text-ink',
            open ? 'bg-paper-3 text-ink' : 'text-ink-3',
          )}
        >
          <IconActions className="size-4" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        side="top"
        align="end"
        sideOffset={8}
        onPointerEnter={hold}
        onPointerLeave={release}
        onCloseAutoFocus={(e) => e.preventDefault()}
        className="squircle min-w-60 rounded-lg border-hairline bg-paper p-1 shadow-none duration-150 ease-out data-[state=closed]:duration-100"
      >
        <DropdownMenuItem className={item} disabled={!canCompact} onSelect={onCompact}>
          <Action icon={IconCompact} title="Compact" detail="Summarise the conversation to free context" command="/compact" />
        </DropdownMenuItem>
        <DropdownMenuItem className={item} onSelect={onClear}>
          <Action icon={IconClear} title="Clear" detail="Start fresh in this folder" command="/clear" />
        </DropdownMenuItem>
        <DropdownMenuItem className={item} disabled={!canReset} onSelect={onReset}>
          <Action icon={IconReset} title="Reset" detail="Erase this chat and start over here" command="/reset" />
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
