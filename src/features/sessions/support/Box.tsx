import { motion } from 'motion/react'
import type { ComponentType, ReactNode } from 'react'

const ease = [0.23, 1, 0.32, 1] as const

/** One block of the support panel: an icon and title, a quiet count, and its body. */
export function Box({
  icon: Icon,
  title,
  meta,
  end,
  children,
}: {
  icon: ComponentType<{ className?: string }>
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
        <Icon className="size-3.5 shrink-0 text-ink-3" />
        <h3 className="text-xs font-medium">{title}</h3>
        {meta && <span className="truncate text-2xs text-ink-3 tabular">{meta}</span>}
        {end && <span className="ml-auto flex shrink-0 items-center gap-1">{end}</span>}
      </header>
      <div className="border-t border-hairline">{children}</div>
    </motion.section>
  )
}
