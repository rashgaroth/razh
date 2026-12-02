import { motion } from 'motion/react'
import { useState } from 'react'
import IconThinking from '~icons/solar/lightbulb-minimalistic-bold-duotone'
import { modelName } from '@/lib/format'
import type { Thinking } from './fromMessages'
import { cn } from '@/lib/utils'
import { Markdown } from '../blocks/Markdown'
import { Box } from './Box'
import { HUE } from './hue'

const ease = [0.23, 1, 0.32, 1] as const
/** Folded height of the body; longer thinking fades out until opened. */
const FOLDED = 220

/** The model's most recent thinking, with the model that wrote it. */
export function ThinkingBox({ thinking, fallbackModel }: { thinking: Thinking; fallbackModel?: string }) {
  const [open, setOpen] = useState(false)
  const model = thinking.model ?? fallbackModel
  const long = thinking.thoughts.join('').length > 700

  return (
    <Box
      icon={IconThinking}
      hue={HUE.thinking}
      title="Thinking"
      meta={thinking.latest ? 'Latest turn' : 'Earlier turn'}
      end={model && <span className="rounded-full bg-paper-2 px-2 py-0.5 text-2xs font-medium text-ink-2">{modelName(model)}</span>}
    >
      <motion.div
        initial={false}
        animate={{ height: open || !long ? 'auto' : FOLDED }}
        transition={{ duration: 0.25, ease }}
        className={cn('overflow-hidden', long && !open && '[mask-image:linear-gradient(to_bottom,black_55%,transparent)]')}
      >
        <div className="divide-y divide-hairline">
          {thinking.thoughts.map((t, i) => (
            <Markdown key={i} text={t} className="px-3 py-2.5 text-[13px] text-ink-2" />
          ))}
        </div>
      </motion.div>
      {long && (
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          className="pressable w-full border-t border-hairline px-3 py-1.5 text-left text-2xs font-medium text-ink-3 transition-colors duration-150 hover:text-ink"
        >
          {open ? 'Show less' : 'Show all'}
        </button>
      )}
    </Box>
  )
}
