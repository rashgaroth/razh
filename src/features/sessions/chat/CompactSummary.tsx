import { motion } from 'motion/react'
import { useId, useState } from 'react'
import IconDown from '~icons/solar/alt-arrow-down-bold-duotone'
import IconHistory from '~icons/solar/history-bold-duotone'
import { cn } from '@/lib/utils'
import { Markdown } from '../blocks/Markdown'

const ease = [0.23, 1, 0.32, 1] as const
const PREVIEW = 112

/**
 * The summary Claude Code writes when a conversation is compacted. The CLI
 * stores it as a user turn; here it reads as what it is, a note about the
 * earlier conversation, folded to a preview until opened.
 */
export function CompactSummary({ text }: { text: string }) {
  const [open, setOpen] = useState(false)
  const bodyId = useId()
  // The CLI's own preamble restates what the header already says.
  const body = text
    .replace(/^This session is being continued from a previous conversation[^\n]*\n+/, '')
    .replace(/^\s*Summary:\s*\n/, '')
    .trim()

  return (
    <section className="squircle w-full max-w-[80ch] rounded-lg border border-hairline">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-controls={bodyId}
        className="pressable flex w-full items-center gap-2 px-3.5 py-2.5 text-left"
      >
        <IconHistory className="size-4 shrink-0 text-ink-3" />
        <span className="flex-1">
          <span className="block text-xs font-medium">Earlier conversation, summarized</span>
          <span className="block text-2xs text-ink-3">The context ran out here; Claude continued from this summary.</span>
        </span>
        <span className="flex items-center gap-1 text-2xs text-ink-3">
          {open ? 'Hide' : 'Read'}
          <IconDown className={cn('size-3 transition-transform duration-200 ease-out', open && 'rotate-180')} />
        </span>
      </button>
      <motion.div
        id={bodyId}
        initial={false}
        animate={{ height: open ? 'auto' : PREVIEW }}
        transition={{ duration: 0.28, ease }}
        // Folded, the preview fades out at the bottom so it reads as "more below".
        className={cn('overflow-hidden px-3.5', !open && '[mask-image:linear-gradient(to_bottom,black_40%,transparent)]')}
        onClick={() => !open && setOpen(true)}
      >
        <Markdown text={body} human className="pb-3 text-[13px] text-ink-2" />
      </motion.div>
    </section>
  )
}
