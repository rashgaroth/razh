import type { ComponentType, CSSProperties, ReactNode } from 'react'
import { cn } from '@/lib/utils'

/**
 * The one empty state: a hue-tinted tile with its icon, a short title and one
 * quiet line, centered in whatever space the parent gives it. The parent sets
 * the height (a flex child, `h-full`, or a fixed block); this fills it.
 */
export function EmptyState({
  icon: Icon,
  hue,
  title,
  children,
  className,
}: {
  icon: ComponentType<{ className?: string }>
  /** OKLCH hue of the tile and icon, so each empty place reads apart at a glance. */
  hue: number
  title: ReactNode
  /** One short line under the title; optional. */
  children?: ReactNode
  className?: string
}) {
  return (
    <div className={cn('empty-state flex flex-1 flex-col items-center justify-center gap-3 px-6 py-8 text-center', className)}>
      <span aria-hidden className="empty-tile squircle grid size-11 place-items-center rounded-lg" style={{ '--h': hue } as CSSProperties}>
        <Icon className="box-icon size-6" />
      </span>
      <div className="space-y-1">
        <p className="text-xs font-medium text-ink-2">{title}</p>
        {children && <p className="mx-auto max-w-[36ch] text-2xs text-ink-3">{children}</p>}
      </div>
    </div>
  )
}
