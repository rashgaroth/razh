import { AnimatePresence, motion } from 'motion/react'
import { useState, type ReactNode } from 'react'
import IconVisit from '~icons/solar/arrow-right-up-bold-duotone'
import IconCheck from '~icons/solar/check-circle-bold'
import IconCopy from '~icons/solar/copy-bold-duotone'
import IconLink from '~icons/solar/link-round-bold-duotone'
import { HoverCard, HoverCardContent, HoverCardTrigger } from '@/components/ui/hover-card'
import { cn } from '@/lib/utils'

const ease = [0.23, 1, 0.32, 1] as const

function parts(href: string) {
  try {
    const u = new URL(href)
    return { host: u.host.replace(/^www\./, ''), rest: `${u.pathname === '/' ? '' : u.pathname}${u.search}${u.hash}` }
  } catch {
    return { host: href, rest: '' }
  }
}

const action =
  'pressable inline-flex h-7 items-center gap-1.5 rounded-md px-2.5 text-2xs font-medium text-ink-2 transition-colors duration-150 hover:bg-paper-2 hover:text-ink'

/** A link that opens in a new tab, with Visit and Copy on hover. */
export function ExternalLink({ href, children, className }: { href: string; children: ReactNode; className?: string }) {
  const [copied, setCopied] = useState(false)
  const { host, rest } = parts(href)

  function copy() {
    void navigator.clipboard.writeText(href)
    setCopied(true)
    setTimeout(() => setCopied(false), 1200)
  }

  return (
    <HoverCard openDelay={250} closeDelay={120}>
      <HoverCardTrigger asChild>
        <a
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          className={cn(
            'break-all text-link underline decoration-link/35 underline-offset-2 transition-[text-decoration-color] duration-150 hover:decoration-link',
            className,
          )}
        >
          {children}
        </a>
      </HoverCardTrigger>
      <HoverCardContent
        side="top"
        align="start"
        className="squircle flex w-auto max-w-96 items-center gap-1 rounded-lg border-hairline bg-paper p-1 shadow-none duration-150"
      >
        <span className="flex min-w-0 items-center gap-1.5 pr-1 pl-1.5">
          <IconLink className="size-3.5 shrink-0 text-ink-3" />
          <span className="min-w-0 truncate text-2xs">
            <span className="font-medium text-ink">{host}</span>
            <span className="text-ink-3">{rest}</span>
          </span>
        </span>
        <span className="h-4 w-px shrink-0 bg-hairline" aria-hidden />
        <a href={href} target="_blank" rel="noopener noreferrer" className={action}>
          <IconVisit className="size-3.5" />
          Visit
        </a>
        <button type="button" onClick={copy} className={cn(action, 'min-w-[4.75rem]')} aria-label={copied ? 'Link copied' : 'Copy link'}>
          <AnimatePresence mode="popLayout" initial={false}>
            <motion.span
              key={copied ? 'ok' : 'copy'}
              initial={{ opacity: 0, filter: 'blur(2px)' }}
              animate={{ opacity: 1, filter: 'blur(0px)' }}
              exit={{ opacity: 0, filter: 'blur(2px)' }}
              transition={{ duration: 0.15, ease }}
              className="inline-flex items-center gap-1.5"
            >
              {copied ? <IconCheck className="size-3.5 text-running" /> : <IconCopy className="size-3.5" />}
              {copied ? 'Copied' : 'Copy'}
            </motion.span>
          </AnimatePresence>
        </button>
      </HoverCardContent>
    </HoverCard>
  )
}
