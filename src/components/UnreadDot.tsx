import { AnimatePresence, motion } from 'motion/react'
import { cn } from '@/lib/utils'

const ease = [0.23, 1, 0.32, 1] as const

/** The unread mark: a small dot that pops in when something new waits to be looked at, and out once it is. */
export function UnreadDot({ show, label = 'Unread', className }: { show: boolean; label?: string; className?: string }) {
  return (
    <AnimatePresence initial={false}>
      {show && (
        <motion.span
          key="unread"
          role="img"
          aria-label={label}
          initial={{ opacity: 0, transform: 'scale(0.5)' }}
          animate={{ opacity: 1, transform: 'scale(1)', transition: { duration: 0.2, ease } }}
          exit={{ opacity: 0, transform: 'scale(0.5)', transition: { duration: 0.12, ease } }}
          className={cn('size-2 shrink-0 rounded-full bg-unread', className)}
        />
      )}
    </AnimatePresence>
  )
}
