import { motion } from 'motion/react'
import { useId, useRef, type ComponentType } from 'react'
import { Tooltip, TooltipContent, TooltipTrigger } from './ui/tooltip'
import { cn } from '@/lib/utils'

export type SegmentOption<T extends string> = {
  value: T
  label: string
  danger?: boolean
  /** Shown instead of the label, which moves to a tooltip and the accessible name. */
  icon?: ComponentType<{ className?: string }>
  iconClass?: string
  /** A count on the segment's corner, like a notification. Hidden at 0. */
  badge?: number
  /** Read after the label, e.g. "changes". */
  badgeLabel?: string
  /** A state dot on the corner instead of a count; `running` breathes. Spelled out by `badgeLabel`. */
  dot?: 'running' | 'error'
}

/**
 * Radio group drawn as a segmented control with a sliding pill. Arrow keys move
 * the choice. Text options get an ink pill; icon options a raised paper pill, so
 * the icons keep their own color.
 */
export function Segmented<T extends string>({
  value,
  options,
  onChange,
  label,
  className,
}: {
  value: T
  options: SegmentOption<T>[]
  onChange: (v: T) => void
  label: string
  className?: string
}) {
  const pillId = useId()
  const refs = useRef<(HTMLButtonElement | null)[]>([])
  const index = options.findIndex((o) => o.value === value)
  // A count badge hangs 6px past its segment's corner; a group that can show one spaces its segments so it never lands on the next.
  const badged = options.some((o) => o.badge !== undefined)

  function move(delta: number) {
    const next = (index + delta + options.length) % options.length
    onChange(options[next].value)
    refs.current[next]?.focus()
  }

  return (
    <div
      role="radiogroup"
      aria-label={label}
      className={cn('squircle inline-flex h-9 items-center rounded-lg bg-paper-2 p-1', badged ? 'gap-2' : 'gap-0.5', className)}
      onKeyDown={(e) => {
        const delta = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key]
        if (delta) {
          e.preventDefault()
          move(delta)
        }
      }}
    >
      {options.map((o, i) => {
        const active = o.value === value
        const Icon = o.icon
        const button = (
          <button
            key={o.value}
            ref={(el) => void (refs.current[i] = el)}
            type="button"
            role="radio"
            aria-checked={active}
            aria-label={
              o.badge ? `${o.label}, ${o.badge} ${o.badgeLabel ?? ''}`.trim() : o.dot ? `${o.label}, ${o.badgeLabel ?? o.dot}` : Icon ? o.label : undefined
            }
            tabIndex={active ? 0 : -1}
            onClick={() => onChange(o.value)}
            className={cn(
              'pressable relative h-full rounded-md px-3 text-xs font-medium transition-colors duration-150',
              Icon ? 'group grid place-items-center' : active ? 'text-paper' : 'text-ink-3 hover:text-ink',
            )}
          >
            {active && (
              <motion.span
                layoutId={pillId}
                transition={{ type: 'spring', duration: 0.35, bounce: 0.12 }}
                className={cn(
                  'squircle absolute inset-0 rounded-md',
                  Icon ? 'bg-paper ring-1 ring-hairline dark:bg-paper-3' : o.danger ? 'bg-error' : 'bg-ink',
                )}
              />
            )}
            {Icon ? (
              <Icon
                className={cn(
                  'relative size-4 transition-opacity duration-150 ease-out',
                  o.iconClass,
                  !active && 'opacity-70 group-hover:opacity-100',
                )}
              />
            ) : (
              <span className="relative">{o.label}</span>
            )}
            {!!o.badge && (
              <span
                aria-hidden
                className="badge-pop absolute -top-1.5 -right-1.5 grid h-4 min-w-4 place-items-center rounded-full bg-badge px-1 text-[10px] leading-none font-semibold text-badge-fg tabular ring-2 ring-paper"
              >
                {o.badge > 99 ? '99+' : o.badge}
              </span>
            )}
            {o.dot && (
              <span aria-hidden className="badge-pop absolute top-0.5 right-0.5 grid size-2 place-items-center">
                {o.dot === 'running' && (
                  <span className="absolute inset-0 rounded-full bg-running motion-safe:animate-[breathe_2.4s_var(--ease-in-out)_infinite]" />
                )}
                <span className={cn('size-1.5 rounded-full', o.dot === 'running' ? 'bg-running' : 'bg-error')} />
              </span>
            )}
          </button>
        )
        if (!Icon) return button
        return (
          <Tooltip key={o.value}>
            <TooltipTrigger asChild>{button}</TooltipTrigger>
            <TooltipContent side="bottom">{o.label}</TooltipContent>
          </Tooltip>
        )
      })}
    </div>
  )
}
