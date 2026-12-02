import { motion } from 'motion/react'
import type { ComponentType, ReactNode } from 'react'
import { hueStyle } from './hue'

const ease = [0.23, 1, 0.32, 1] as const


/** One block of the support panel: an icon and title, a quiet count, and its body. */
export function Box({
  icon: Icon,
  hue,
  title,
  meta,
  end,
  children,
}: {
  icon: ComponentType<{ className?: string }>
  /** Icon hue; without one the icon stays a quiet `ink-3`. */
  hue?: number
  title: string
  meta?: ReactNode
  end?: ReactNode
  children: ReactNode
}) {
  return (
    <motion.section
      aria-label={title}
      initial={{ opacity: 0, transform: 'translateY(4px)' }}
      animate={{ opacity: 1, transform: 'translateY(0px)' }}
      transition={{ duration: 0.2, ease }}
      className="squircle overflow-hidden rounded-lg border border-hairline bg-paper"
    >
      <header className="flex items-center gap-2 px-3 py-2">
        <span className={hue === undefined ? 'grid shrink-0 text-ink-3' : 'box-icon grid shrink-0'} style={hue === undefined ? undefined : hueStyle(hue)}>
          <Icon className="size-3.5" />
        </span>
        <h3 className="text-xs font-medium">{title}</h3>
        {meta && <span className="truncate text-2xs text-ink-3 tabular">{meta}</span>}
        {end && <span className="ml-auto flex shrink-0 items-center gap-1">{end}</span>}
      </header>
      <div className="border-t border-hairline">{children}</div>
    </motion.section>
  )
}
