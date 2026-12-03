import { useState } from 'react'
import { Segmented } from '@/components/Segmented'
import { cn } from '@/lib/utils'
import { parseCron, switchKind, toCron, WEEK, type Recurrence, type RecurrenceKind } from './recurrence'
import { TimePicker } from './TimePicker'

const KINDS: { value: RecurrenceKind; label: string }[] = [
  { value: 'hourly', label: 'Hourly' },
  { value: 'daily', label: 'Daily' },
  { value: 'weekdays', label: 'Weekdays' },
  { value: 'weekly', label: 'Weekly' },
  { value: 'custom', label: 'Custom' },
]

const nextFmt = new Intl.DateTimeFormat(undefined, { weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })

/**
 * When a schedule runs: a preset (Segmented) with its time and days, or a raw
 * cron expression. The cron and the next three runs read underneath.
 */
export function RecurrenceEditor({ cron, next, error, onChange }: { cron: string; next: number[]; error?: string; onChange: (cron: string) => void }) {
  // Custom stays picked while its text is edited, even when the text happens to match a preset.
  const [forceCustom, setForceCustom] = useState(false)
  const parsed = parseCron(cron)
  const r: Recurrence = forceCustom ? { kind: 'custom', cron } : parsed
  const [draft, setDraft] = useState(cron)
  const [draftFor, setDraftFor] = useState(cron)
  if (draftFor !== cron) {
    setDraftFor(cron)
    setDraft(cron)
  }

  const set = (next: Recurrence) => {
    const c = toCron(next)
    if (c !== cron) onChange(c)
  }

  return (
    <div className="space-y-2.5">
      <Segmented
        label="Repeats"
        value={r.kind}
        options={KINDS}
        onChange={(kind) => {
          setForceCustom(kind === 'custom')
          set(switchKind(r, kind))
        }}
      />

      <div className="flex flex-wrap items-center gap-2">
        {r.kind === 'hourly' && (
          <>
            <span className="text-xs text-ink-2">At minute</span>
            <TimePicker hourless hour={0} minute={r.minute} onChange={(_, minute) => set({ ...r, minute })} />
          </>
        )}
        {(r.kind === 'daily' || r.kind === 'weekdays' || r.kind === 'weekly') && (
          <>
            <span className="text-xs text-ink-2">At</span>
            <TimePicker hour={r.hour} minute={r.minute} onChange={(hour, minute) => set({ ...r, hour, minute })} />
          </>
        )}
        {r.kind === 'weekly' && (
          <div role="group" aria-label="Days" className="flex gap-1">
            {WEEK.map((d) => {
              const on = r.days.includes(d.day)
              return (
                <button
                  key={d.day}
                  type="button"
                  aria-pressed={on}
                  // The last day stays: a weekly schedule runs on at least one.
                  onClick={() => (on ? r.days.length > 1 && set({ ...r, days: r.days.filter((x) => x !== d.day) }) : set({ ...r, days: [...r.days, d.day].sort() }))}
                  className={cn(
                    'squircle pressable h-8 w-10 rounded-md text-2xs font-medium transition-colors duration-150',
                    on ? 'bg-ink text-paper' : 'bg-paper-2 text-ink-2 hover:bg-paper-3',
                  )}
                >
                  {d.short}
                </button>
              )
            })}
          </div>
        )}
        {r.kind === 'custom' && (
          <input
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={() => draft.trim() !== cron && onChange(draft.trim())}
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.currentTarget.blur()
              if (e.key === 'Escape') setDraft(cron)
            }}
            spellCheck={false}
            aria-label="Cron expression"
            placeholder="minute hour day month weekday"
            className="squircle h-8 w-56 rounded-md bg-paper-2 px-2.5 font-mono text-xs outline-none placeholder:text-ink-3 focus:ring-1 focus:ring-ink-3/40"
          />
        )}
      </div>

      {error ? (
        <p className="text-2xs text-error">{error}</p>
      ) : (
        <p className="flex flex-wrap items-center gap-x-2 text-2xs text-ink-3">
          <code className="font-mono">{cron}</code>
          {next.length > 0 && <span>Next: {next.map((t) => nextFmt.format(t)).join(' · ')}</span>}
        </p>
      )}
    </div>
  )
}
