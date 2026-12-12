import { AnimatePresence, motion } from 'motion/react'
import { useState } from 'react'
import IconCheck from '~icons/solar/check-circle-bold'
import IconCopy from '~icons/solar/copy-bold-duotone'
import IconText from '~icons/solar/document-text-bold-duotone'
import { BoxDialog } from '../support/BoxDialog'

const ease = [0.23, 1, 0.32, 1] as const

/** Hue of pasted-text chips and their dialog, so a paste reads apart from a PDF. */
export const PASTE_HUE = 225

/** "312 lines", for a paste's chip. */
export function lineCount(text: string) {
  const lines = text.split('\n').length
  return `${lines.toLocaleString('en-US')} ${lines === 1 ? 'line' : 'lines'}`
}

/** "312 lines · 12,480 characters", for a paste's dialog. */
const pasteMeta = (text: string) => `${lineCount(text)} · ${text.length.toLocaleString('en-US')} characters`

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <button
      type="button"
      aria-label={copied ? 'Copied' : 'Copy text'}
      onClick={() => {
        void navigator.clipboard.writeText(text)
        setCopied(true)
        setTimeout(() => setCopied(false), 1200)
      }}
      className="pressable grid size-7 place-items-center rounded-md text-ink-3 transition-colors duration-150 hover:bg-paper-2 hover:text-ink"
    >
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.span
          key={copied ? 'ok' : 'copy'}
          initial={{ opacity: 0, filter: 'blur(2px)', transform: 'scale(0.85)' }}
          animate={{ opacity: 1, filter: 'blur(0px)', transform: 'scale(1)' }}
          exit={{ opacity: 0, filter: 'blur(2px)', transform: 'scale(0.85)' }}
          transition={{ duration: 0.16, ease }}
        >
          {copied ? <IconCheck className="size-4 text-running" /> : <IconCopy className="size-4" />}
        </motion.span>
      </AnimatePresence>
    </button>
  )
}

/** A long paste opened full size: its name, size and a copy button over the text as it was pasted. */
export function PastedTextDialog({ name, text, open, onOpenChange }: { name: string; text: string; open: boolean; onOpenChange: (open: boolean) => void }) {
  return (
    <BoxDialog open={open} onOpenChange={onOpenChange} icon={IconText} hue={PASTE_HUE} title={name} meta={pasteMeta(text)} end={<CopyButton text={text} />}>
      <pre className="px-4 py-3 font-mono text-2xs leading-relaxed break-words whitespace-pre-wrap text-ink-2 select-text">{text}</pre>
    </BoxDialog>
  )
}
