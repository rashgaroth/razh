import { useState } from 'react'
import IconPen from '~icons/solar/pen-bold-duotone'
import { Markdown } from '@/features/sessions/blocks/Markdown'
import { cn } from '@/lib/utils'

/** A prompt past either of these opens folded, so the rest of the schedule stays in view. */
const LONG_CHARS = 700
const LONG_LINES = 14
/** How tall a folded prompt stands, as the Plan box folds. */
const FOLDED = 260

const quietButton = 'squircle pressable inline-flex items-center gap-1 rounded-md px-2 py-1 text-2xs text-ink-3 transition-colors duration-150 hover:bg-paper-3 hover:text-ink'

/**
 * A schedule's prompt. It reads as formatted text (lists, code, line breaks kept)
 * and turns into a plain field only on Edit; leaving the field saves, Escape
 * puts the saved prompt back, ⌘Enter finishes.
 */
export function PromptField({ value, error, onSave }: { value: string; error?: string; onSave: (next: string) => void }) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(value)
  const [expanded, setExpanded] = useState(false)
  const long = value.length > LONG_CHARS || value.split('\n').length > LONG_LINES
  const folded = long && !expanded

  const edit = () => {
    setDraft(value)
    setEditing(true)
  }

  if (editing)
    return (
      <textarea
        autoFocus
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => {
          setEditing(false)
          if (draft.trim() && draft.trim() !== value) onSave(draft.trim())
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) e.currentTarget.blur()
          if (e.key === 'Escape') {
            setDraft(value)
            setEditing(false)
          }
        }}
        aria-label="Prompt"
        className="squircle field-sizing-content max-h-[60vh] min-h-32 w-full resize-none rounded-md bg-paper-2 px-3 py-2.5 text-xs leading-relaxed outline-none focus:ring-1 focus:ring-ink-3/40"
      />
    )

  return (
    <div className={cn('squircle rounded-md bg-paper-2', error && 'ring-1 ring-error/50')}>
      {/* Folded like the Plan and Thinking boxes: 260px, fading out instead of cutting a line in half. */}
      <div
        style={folded ? { maxHeight: FOLDED } : undefined}
        className={cn('overflow-hidden px-3 pt-2.5', folded && '[mask-image:linear-gradient(to_bottom,black_55%,transparent)]')}
      >
        <Markdown text={value} human className="text-xs leading-relaxed" />
      </div>
      <div className="flex items-center gap-1 px-1.5 py-1.5">
        {long && (
          <button type="button" onClick={() => setExpanded(!expanded)} aria-expanded={expanded} className={quietButton}>
            {expanded ? 'Show less' : 'Show all'}
          </button>
        )}
        <button type="button" onClick={edit} className={cn(quietButton, 'ml-auto')}>
          <IconPen className="size-3" />
          Edit
        </button>
      </div>
    </div>
  )
}
