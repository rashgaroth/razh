import { motion } from 'motion/react'
import type { ReactNode } from 'react'
import IconClose from '~icons/solar/close-linear'
import { cn } from '@/lib/utils'
import { RUN_STATE } from './runState'

/**
 * A tab in a strip whose selection is an ink pill sliding between tabs
 * (shared layout: every tab of one strip passes the same `pill` id).
 */
export function PillTab({
  id,
  selected,
  pill,
  wide,
  onSelect,
  children,
}: {
  id: string
  selected: boolean
  pill: string
  /** Room for a longer label (an agent's task) before it truncates. */
  wide?: boolean
  onSelect: () => void
  children: ReactNode
}) {
  return (
    <button
      type="button"
      role="tab"
      id={id}
      aria-selected={selected}
      onClick={onSelect}
      className={cn(
        'pressable relative flex h-7 shrink-0 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium transition-colors duration-150',
        wide ? 'max-w-72' : 'max-w-44',
        selected ? 'text-paper' : 'text-ink-3 hover:text-ink',
      )}
    >
      {selected && <motion.span layoutId={pill} transition={{ type: 'spring', duration: 0.35, bounce: 0.12 }} className="squircle absolute inset-0 rounded-md bg-ink" />}
      <span className="relative flex min-w-0 items-center gap-1.5">{children}</span>
    </button>
  )
}

/**
 * A `PillTab` for something that runs: a state dot that breathes while it
 * runs, its title, an optional quiet tail, and a close × once it has ended.
 */
export function RunTab({
  id,
  selected,
  pill,
  state,
  title,
  tail,
  onSelect,
  onClose,
}: {
  id: string
  selected: boolean
  pill: string
  state: keyof typeof RUN_STATE
  title: string
  tail?: string
  onSelect: () => void
  /** Offered only once it has ended. */
  onClose?: () => void
}) {
  const live = state === 'running'
  const closable = !live && onClose
  return (
    <span className="group relative flex shrink-0 items-center">
      <PillTab id={id} selected={selected} pill={pill} wide={!!tail} onSelect={onSelect}>
        <span className="relative grid size-2 shrink-0 place-items-center" aria-hidden>
          {live && <span className="absolute inset-0 rounded-full bg-running motion-safe:animate-[breathe_2.4s_var(--ease-in-out)_infinite]" />}
          <span className={cn('size-1.5 rounded-full', RUN_STATE[state].dot)} />
        </span>
        <span className="min-w-0 truncate">{title}</span>
        {/* The tail gives way first, so the title stays readable. */}
        {tail && <span className={cn('min-w-0 max-w-24 shrink-[4] truncate font-normal', selected ? 'text-paper/60' : 'text-ink-3')}>{tail}</span>}
        <span className="sr-only">, {RUN_STATE[state].label}</span>
        {closable && <span className="w-3.5 shrink-0" aria-hidden />}
      </PillTab>
      {closable && (
        <button
          type="button"
          onClick={onClose}
          aria-label={`Close ${title}`}
          className={cn(
            'pressable absolute right-1 grid size-4 place-items-center rounded transition-colors duration-150',
            selected ? 'text-paper/70 hover:text-paper' : 'text-ink-3 hover:bg-paper-3 hover:text-ink',
          )}
        >
          <IconClose className="size-3" />
        </button>
      )}
    </span>
  )
}
