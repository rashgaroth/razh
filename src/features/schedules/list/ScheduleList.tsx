import { motion } from 'motion/react'
import { useEffect, useRef, useState } from 'react'
import IconNew from '~icons/solar/pen-new-square-bold-duotone'
import IconSearch from '~icons/solar/magnifer-bold-duotone'
import { EmptyState } from '@/components/EmptyState'
import { UnreadDot } from '@/components/UnreadDot'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useSeen } from '@/features/sessions/list/unread'
import { timeAgo } from '@/lib/format'
import { cn } from '@/lib/utils'
import { BypassMark } from '../BypassMark'
import { describeCron } from '../detail/recurrence'
import { wantsLook, type Schedule } from '../model'
import { RunState } from '../RunState'

function Pill() {
  return <motion.span layoutId="schedules-active" transition={{ type: 'spring', duration: 0.35, bounce: 0.12 }} className="squircle absolute inset-0 rounded-md bg-ink" />
}

const matches = (s: Schedule, q: string) => !q || `${s.name} ${s.prompt} ${s.cwd}`.toLowerCase().includes(q)

/** The left pane: search and a new-schedule button, like the sessions list, then every schedule, active first. */
export function ScheduleList({
  schedules,
  loading,
  error,
  selected,
  onSelect,
  asking,
  onNew,
}: {
  schedules: Schedule[]
  loading: boolean
  error?: string
  selected?: string
  onSelect: (id: string) => void
  /** The talk for a new schedule is open on the right. */
  asking: boolean
  onNew: () => void
}) {
  const [query, setQuery] = useState('')
  const seen = useSeen()
  const search = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const q = query.trim().toLowerCase()
  const groups = [
    { key: 'active', label: 'Active', items: schedules.filter((s) => s.enabled && matches(s, q)) },
    { key: 'paused', label: 'Paused', items: schedules.filter((s) => !s.enabled && matches(s, q)) },
  ].filter((g) => g.items.length)

  // `/` jumps to search from anywhere on the page that is not a text field.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement
      if (e.key !== '/' || t.isContentEditable || /^(INPUT|TEXTAREA)$/.test(t.tagName)) return
      e.preventDefault()
      search.current?.focus()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  function onListKey(e: React.KeyboardEvent) {
    const rows = [...(listRef.current?.querySelectorAll<HTMLButtonElement>('[data-row]') ?? [])]
    const i = rows.indexOf(document.activeElement as HTMLButtonElement)
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key]
    if (!step || i < 0) return
    e.preventDefault()
    const next = rows[i + step]
    if (next) next.focus()
    else if (step < 0) search.current?.focus()
  }

  return (
    <div className="flex h-full flex-col">
      <div className="mx-3 mt-3 mb-2 flex items-center gap-1.5">
        <label className="group flex h-8 min-w-0 flex-1 items-center gap-2 rounded-md bg-paper-2 px-2.5 text-ink-3 ring-ink-3/0 transition-[box-shadow] duration-150 focus-within:ring-1 focus-within:ring-ink-3/40">
          <IconSearch className="size-3.5 shrink-0 transition-colors duration-150 group-focus-within:text-ink" />
          <input
            ref={search}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault()
                listRef.current?.querySelector<HTMLButtonElement>('[data-row]')?.focus()
              }
              if (e.key === 'Escape') setQuery('')
            }}
            placeholder="Search schedules"
            aria-label="Search schedules"
            className="w-full bg-transparent text-xs text-ink outline-none placeholder:text-ink-3"
          />
          <kbd className="font-mono text-2xs text-ink-3">/</kbd>
        </label>
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              onClick={onNew}
              aria-label="New schedule"
              aria-pressed={asking}
              className="squircle pressable grid size-8 shrink-0 place-items-center rounded-md bg-paper-2 text-ink-3 transition-colors duration-150 hover:bg-paper-3 hover:text-ink aria-pressed:bg-ink aria-pressed:text-paper"
            >
              <IconNew className="size-4" />
            </button>
          </TooltipTrigger>
          <TooltipContent side="bottom">New schedule</TooltipContent>
        </Tooltip>
      </div>

      <div ref={listRef} onKeyDown={onListKey} className="flex-1 overflow-y-auto px-2 pb-3">
        {loading && <p className="px-2 py-6 text-xs text-ink-3">Reading schedules…</p>}
        {error && <p className="px-2 py-6 text-xs text-error">Could not read schedules. {error}</p>}
        {q && groups.length === 0 && (
          <EmptyState icon={IconSearch} hue={250} title="No match">
            Nothing matches “{query.trim()}”.
          </EmptyState>
        )}

        {groups.map((g) => (
          <section key={g.key} className="mt-2">
            <h3 className="flex items-center px-2 pb-1 text-2xs font-medium tracking-wide text-ink-3 uppercase">
              <span>{g.label}</span>
              <span className="ml-auto tabular">{g.items.length}</span>
            </h3>
            <ul>
              {g.items.map((s) => {
                const active = s.id === selected
                const last = s.runs[0]
                const next = s.next[0]
                return (
                  <li key={s.id}>
                    <button
                      type="button"
                      data-row
                      onClick={() => onSelect(s.id)}
                      aria-current={active ? 'true' : undefined}
                      className={cn(
                        'pressable relative flex w-full flex-col gap-0.5 rounded-md px-2 py-1.5 text-left outline-none',
                        'hover:bg-paper-2 focus-visible:bg-paper-2',
                        active && 'text-paper hover:bg-transparent focus-visible:bg-transparent',
                      )}
                    >
                      {active && <Pill />}
                      <span className="relative flex items-center gap-2">
                        <span className={cn('min-w-0 flex-1 truncate text-xs font-medium', !s.enabled && !active && 'text-ink-3')}>{s.name}</span>
                        {s.permissionMode === 'bypassPermissions' && <BypassMark onInk={active} />}
                        <UnreadDot show={wantsLook(s, seen)} label="Has a run to look at" />
                      </span>
                      <span className={cn('relative block truncate text-2xs', active ? 'text-paper/70' : 'text-ink-3')}>
                        {describeCron(s.cron)}
                        {next ? ` · next ${timeAgo(next)}` : ''}
                      </span>
                      {last && <RunState status={last.status} onInk={active} className="relative" />}
                    </button>
                  </li>
                )
              })}
            </ul>
          </section>
        ))}
      </div>
    </div>
  )
}
