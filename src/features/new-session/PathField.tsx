import { useQuery } from '@tanstack/react-query'
import { AnimatePresence, motion } from 'motion/react'
import { forwardRef, useDeferredValue, useEffect, useState } from 'react'
import IconFolder from '~icons/solar/folder-2-bold-duotone'
import IconBranch from '~icons/solar/branching-paths-down-bold-duotone'
import { api } from '@/lib/api'
import { tilde } from '@/lib/format'
import { cn } from '@/lib/utils'

export type DirEntry = { name: string; path: string; git: boolean }

const ease = [0.23, 1, 0.32, 1] as const

/**
 * Path input with inline folder suggestions.
 * Tab or Enter on a suggestion descends into it; Enter with no open list
 * confirms the folder.
 */
export const PathField = forwardRef<
  HTMLInputElement,
  { value: string; home?: string; onChange: (v: string) => void; onConfirm: () => void }
>(function PathField({ value, home, onChange, onConfirm }, ref) {
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const q = useDeferredValue(value)

  const suggestions = useQuery({
    queryKey: ['fs-complete', q],
    queryFn: () => api<{ dir: string; entries: DirEntry[] }>(`/api/fs/complete?q=${encodeURIComponent(q)}`),
    placeholderData: (prev) => prev,
    staleTime: 10_000,
  })
  const entries = suggestions.data?.entries ?? []
  const showList = open && entries.length > 0

  useEffect(() => setActive(0), [q])

  function descend(entry: DirEntry) {
    onChange(`${tilde(entry.path, home)}/`)
    setActive(0)
  }

  return (
    <div className="relative">
      <label
        className={cn(
          'squircle flex h-11 items-center gap-2.5 rounded-lg bg-paper-2 px-3.5 transition-[box-shadow] duration-150',
          'focus-within:ring-1 focus-within:ring-ink-3/40',
        )}
      >
        <IconFolder className="size-4 shrink-0 text-ink-3" />
        <input
          ref={ref}
          value={value}
          spellCheck={false}
          autoComplete="off"
          aria-label="Folder path"
          aria-expanded={showList}
          aria-controls="path-suggestions"
          aria-activedescendant={showList ? `path-opt-${active}` : undefined}
          role="combobox"
          placeholder="~/Documents/project"
          onFocus={() => setOpen(true)}
          onBlur={() => setOpen(false)}
          onChange={(e) => {
            onChange(e.target.value)
            setOpen(true)
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown' && showList) {
              e.preventDefault()
              setActive((i) => (i + 1) % entries.length)
            } else if (e.key === 'ArrowUp' && showList) {
              e.preventDefault()
              setActive((i) => (i - 1 + entries.length) % entries.length)
            } else if (e.key === 'Tab' && showList && !e.shiftKey) {
              e.preventDefault()
              descend(entries[active])
            } else if (e.key === 'Enter') {
              e.preventDefault()
              if (showList && !value.endsWith('/')) descend(entries[active])
              else {
                setOpen(false)
                onConfirm()
              }
            } else if (e.key === 'Escape') {
              setOpen(false)
            }
          }}
          className="h-full flex-1 bg-transparent font-mono text-sm outline-none placeholder:text-ink-3"
        />
        <kbd className="hidden rounded bg-paper-3 px-1.5 py-0.5 text-2xs text-ink-3 sm:block">Tab</kbd>
      </label>

      <AnimatePresence>
        {showList && (
          <motion.ul
            id="path-suggestions"
            role="listbox"
            initial={{ opacity: 0, transform: 'translateY(-4px) scale(0.99)' }}
            animate={{ opacity: 1, transform: 'translateY(0px) scale(1)' }}
            exit={{ opacity: 0, transition: { duration: 0.1 } }}
            transition={{ duration: 0.16, ease }}
            style={{ transformOrigin: 'top center' }}
            className="squircle absolute inset-x-0 top-full z-20 mt-1.5 max-h-72 overflow-y-auto rounded-lg border border-hairline bg-paper p-1"
          >
            {entries.map((entry, i) => (
              <li
                key={entry.path}
                id={`path-opt-${i}`}
                role="option"
                aria-selected={i === active}
                onMouseDown={(e) => e.preventDefault()}
                onMouseEnter={() => setActive(i)}
                onClick={() => descend(entry)}
                className="relative flex cursor-pointer items-center gap-2 rounded-md px-2.5 py-1.5 text-xs"
              >
                {i === active && (
                  <motion.span
                    layoutId="path-active"
                    transition={{ type: 'spring', duration: 0.3, bounce: 0.1 }}
                    className="absolute inset-0 rounded-md bg-paper-2"
                  />
                )}
                <IconFolder className="relative size-3.5 shrink-0 text-ink-3" />
                <span className="relative truncate font-mono">{entry.name}</span>
                {entry.git && <IconBranch className="relative ml-auto size-3.5 shrink-0 text-ink-3" aria-label="Git repository" />}
              </li>
            ))}
          </motion.ul>
        )}
      </AnimatePresence>
    </div>
  )
})
