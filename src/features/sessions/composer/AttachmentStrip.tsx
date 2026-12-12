import { AnimatePresence, motion } from 'motion/react'
import { useState, type CSSProperties } from 'react'
import IconRemove from '~icons/solar/close-circle-bold-duotone'
import IconDocument from '~icons/solar/document-text-bold-duotone'
import { lineCount, PASTE_HUE, PastedTextDialog } from '../chat/PastedText'
import type { Attached } from '../useLiveSession'

const ease = [0.23, 1, 0.32, 1] as const

/** One chip: a PDF shows its name; a long paste shows its size and opens its text on click. */
function Chip({ item, onRemove }: { item: Attached; onRemove: () => void }) {
  const [open, setOpen] = useState(false)
  const pasted = item.kind === 'text'
  const label = (
    <>
      <span
        className={pasted ? 'hue-tile grid h-6 w-9 shrink-0 place-items-center rounded-sm' : 'grid h-6 w-9 shrink-0 place-items-center rounded-sm bg-paper-3'}
        style={pasted ? ({ '--h': PASTE_HUE } as CSSProperties) : undefined}
      >
        <IconDocument className={pasted ? 'box-icon size-3.5' : 'size-3.5 text-ink-3'} aria-hidden />
      </span>
      <span className="max-w-40 truncate text-2xs font-medium">{item.name}</span>
      {pasted && <span className="text-2xs whitespace-nowrap text-ink-3 tabular">{lineCount(item.data)}</span>}
    </>
  )
  return (
    <motion.li
      layout="position"
      initial={{ opacity: 0, transform: 'scale(0.95)' }}
      animate={{ opacity: 1, transform: 'scale(1)' }}
      exit={{ opacity: 0, transform: 'scale(0.95)', transition: { duration: 0.1 } }}
      transition={{ duration: 0.16, ease }}
      className="squircle group flex h-8 items-center gap-1 rounded-md bg-paper p-1 ring-1 ring-hairline ring-inset"
    >
      {pasted ? (
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label={`View ${item.name}`}
          className="pressable flex min-w-0 items-center gap-2 rounded-sm pr-1 transition-colors duration-150 hover:bg-paper-2"
        >
          {label}
        </button>
      ) : (
        <span className="flex min-w-0 items-center gap-2 pr-1">{label}</span>
      )}
      <button
        type="button"
        onClick={onRemove}
        aria-label={`Remove ${item.name}`}
        className="pressable grid size-6 shrink-0 place-items-center rounded-sm text-ink-3 transition-colors duration-150 hover:bg-paper-2 hover:text-ink"
      >
        <IconRemove className="size-3.5" />
      </button>
      {pasted && <PastedTextDialog name={item.name} text={item.data} open={open} onOpenChange={setOpen} />}
    </motion.li>
  )
}

/** PDFs and long pastes waiting above the composer's text; images live in the text as markers instead. */
export function AttachmentStrip({ items, onRemove }: { items: Attached[]; onRemove: (id: string) => void }) {
  return (
    <AnimatePresence initial={false}>
      {items.length > 0 && (
        <motion.ul
          key="strip"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0, transition: { duration: 0.1 } }}
          transition={{ duration: 0.16, ease }}
          className="flex flex-wrap gap-1.5 px-0.5 pt-0.5 pb-1.5"
          aria-label="Attachments"
        >
          <AnimatePresence initial={false}>
            {items.map((a) => (
              <Chip key={a.id} item={a} onRemove={() => onRemove(a.id)} />
            ))}
          </AnimatePresence>
        </motion.ul>
      )}
    </AnimatePresence>
  )
}
