import IconCheck from '~icons/solar/check-read-linear'
import { cn } from '@/lib/utils'
import { TAGS, type TagColor } from './folderTags'

/**
 * Finder's tag row: seven color circles and "none". The picked one carries a
 * check; arrow keys move along the row. Used in the folder tag popover.
 */
export function TagSwatches({ value, onPick }: { value?: TagColor; onPick: (color: TagColor | null) => void }) {
  const options: (TagColor | null)[] = [...TAGS.map((t) => t.color), null]
  return (
    <div
      role="radiogroup"
      aria-label="Folder color"
      className="flex items-center gap-1.5"
      onKeyDown={(e) => {
        const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key]
        if (!step) return
        e.preventDefault()
        const buttons = [...e.currentTarget.querySelectorAll<HTMLButtonElement>('button')]
        const i = buttons.indexOf(document.activeElement as HTMLButtonElement)
        buttons[(i + step + buttons.length) % buttons.length]?.focus()
      }}
    >
      {options.map((color) => {
        const tag = TAGS.find((t) => t.color === color)
        const on = (value ?? null) === color
        return (
          <button
            key={color ?? 'none'}
            type="button"
            role="radio"
            aria-checked={on}
            aria-label={tag?.label ?? 'No color'}
            tabIndex={on ? 0 : -1}
            onClick={() => onPick(color)}
            className={cn(
              'pressable grid size-5 place-items-center rounded-full outline-none transition-transform duration-150 ease-out focus-visible:ring-2 focus-visible:ring-ink-3/50 focus-visible:ring-offset-1 focus-visible:ring-offset-paper [@media(hover:hover)]:hover:scale-115',
              tag ? tag.dot : 'ring-1 ring-inset ring-hairline',
            )}
          >
            {on && tag && <IconCheck className="size-3 text-paper" />}
            {/* "None" is a hollow circle crossed through, Finder's way. */}
            {!tag && <span aria-hidden className={cn('h-px w-3 -rotate-45 bg-ink-3', on && 'bg-ink')} />}
          </button>
        )
      })}
    </div>
  )
}
