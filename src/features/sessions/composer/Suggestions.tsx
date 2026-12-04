import { Fragment, useEffect, useRef } from 'react'
import { cn } from '@/lib/utils'

export type SuggestionRow = { key: string; label: string; detail?: string; hint?: string; group?: string }

/**
 * The `/` and `@` list above the composer. The textarea keeps focus and owns
 * the keys; this only draws. Opens, closes and moves without animation: it is
 * driven by typing, and anything slower than the keystroke feels late.
 */
export function Suggestions({
  id,
  rows,
  active,
  status,
  multi,
  opens,
  onPick,
  onHover,
}: {
  id: string
  rows: SuggestionRow[]
  active: number
  /** Shown instead of rows while loading, on error, or with no match. */
  status?: string
  /** Tab adds another (commands); otherwise Tab picks like Enter. */
  multi: boolean
  /** The active row is a folder: Tab opens it instead. */
  opens?: boolean
  onPick: (index: number) => void
  onHover: (index: number) => void
}) {
  const list = useRef<HTMLDivElement>(null)

  useEffect(() => {
    list.current?.querySelector(`#${CSS.escape(`${id}-${active}`)}`)?.scrollIntoView({ block: 'nearest' })
  }, [id, active])

  return (
    <div className="squircle absolute inset-x-0 bottom-full z-20 mb-2 overflow-hidden rounded-lg border border-hairline bg-paper">
      <div ref={list} id={id} role="listbox" aria-label="Suggestions" className="max-h-80 overflow-y-auto p-1">
        {status ? (
          <p className="px-2.5 py-2 text-xs text-ink-3">{status}</p>
        ) : (
          rows.map((row, i) => (
            <Fragment key={row.key}>
              {row.group && row.group !== rows[i - 1]?.group && (
                <p className="px-2.5 pt-2 pb-1 text-2xs font-medium tracking-wide text-ink-3 uppercase first:pt-1" aria-hidden>
                  {row.group}
                </p>
              )}
              <div
                id={`${id}-${i}`}
                role="option"
                aria-selected={i === active}
                onMouseDown={(e) => e.preventDefault()}
                onMouseMove={() => i !== active && onHover(i)}
                onClick={() => onPick(i)}
                className={cn(
                  'squircle flex cursor-default items-baseline gap-3 rounded-md px-2.5 py-1.5',
                  i === active ? 'bg-ink text-paper' : 'text-ink',
                )}
              >
                <span className="shrink-0 font-mono text-xs">{row.label}</span>
                {row.hint && <span className={cn('shrink-0 font-mono text-2xs', i === active ? 'text-paper/60' : 'text-ink-3')}>{row.hint}</span>}
                {row.detail && (
                  <span className={cn('min-w-0 flex-1 truncate text-2xs', i === active ? 'text-paper/75' : 'text-ink-3')}>{row.detail}</span>
                )}
              </div>
            </Fragment>
          ))
        )}
      </div>
      <p className="flex gap-3 border-t border-hairline px-3 py-1.5 text-2xs text-ink-3" aria-hidden>
        <span>
          <kbd>↑↓</kbd> move
        </span>
        {multi && (
          <span>
            <kbd>Tab</kbd> add another
          </span>
        )}
        {opens && (
          <span>
            <kbd>Tab</kbd> open folder
          </span>
        )}
        <span>
          <kbd>Enter</kbd> pick
        </span>
        <span>
          <kbd>Esc</kbd> close
        </span>
      </p>
    </div>
  )
}
