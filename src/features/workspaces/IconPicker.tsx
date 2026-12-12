import { useState, type CSSProperties } from 'react'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { cn } from '@/lib/utils'
import { ICONS, iconOf } from './icons'

const SIZES = { sm: 'size-8 rounded-md [&_svg]:size-4', md: 'size-10 rounded-lg [&_svg]:size-5', lg: 'size-12 rounded-lg [&_svg]:size-6' }

/** A workspace's icon on its own hue-tinted squircle tile. */
export function IconTile({ icon, size = 'md', className }: { icon: string; size?: keyof typeof SIZES; className?: string }) {
  const { Icon, hue } = iconOf(icon)
  return (
    <span aria-hidden className={cn('hue-tile squircle grid shrink-0 place-items-center', SIZES[size], className)} style={{ '--h': hue } as CSSProperties}>
      <Icon className="box-icon" />
    </span>
  )
}

/**
 * The icon tile as a button that opens the icon set in a popover: a 6-wide
 * grid, arrow keys between icons, the current one inked. Picking closes it.
 */
export function IconPicker({ value, onChange, size = 'md', disabled }: { value: string; onChange: (icon: string) => void; size?: keyof typeof SIZES; disabled?: boolean }) {
  const [open, setOpen] = useState(false)
  const keys = Object.keys(ICONS)
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild disabled={disabled}>
        <button
          type="button"
          aria-label={`Icon: ${iconOf(value).label}. Change`}
          className="squircle pressable shrink-0 rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ink-3/50 data-[state=open]:ring-2 data-[state=open]:ring-ink-3/40"
        >
          <IconTile icon={value} size={size} />
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        sideOffset={6}
        className="squircle w-auto origin-(--radix-popover-content-transform-origin) rounded-lg border-hairline bg-paper p-2 shadow-none"
        onOpenAutoFocus={(e) => {
          e.preventDefault()
          ;(e.currentTarget as HTMLElement).querySelector<HTMLButtonElement>('[aria-checked="true"]')?.focus()
        }}
      >
        <div
          role="radiogroup"
          aria-label="Workspace icon"
          className="grid grid-cols-6 gap-1"
          onKeyDown={(e) => {
            const step = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: 6, ArrowUp: -6 }[e.key]
            if (!step) return
            e.preventDefault()
            const buttons = [...e.currentTarget.querySelectorAll<HTMLButtonElement>('button')]
            const at = buttons.indexOf(document.activeElement as HTMLButtonElement)
            buttons[(at + step + buttons.length) % buttons.length]?.focus()
          }}
        >
          {keys.map((key) => {
            const { Icon, hue, label } = ICONS[key]!
            const on = key === value
            return (
              <button
                key={key}
                type="button"
                role="radio"
                aria-checked={on}
                aria-label={label}
                tabIndex={on ? 0 : -1}
                onClick={() => {
                  if (!on) onChange(key)
                  setOpen(false)
                }}
                className={cn(
                  'squircle pressable grid size-9 place-items-center rounded-md outline-none transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-ink-3/50',
                  on ? 'hue-tile' : 'hover:bg-paper-2',
                )}
                style={{ '--h': hue } as CSSProperties}
              >
                <Icon className="box-icon size-5" />
              </button>
            )
          })}
        </div>
      </PopoverContent>
    </Popover>
  )
}
