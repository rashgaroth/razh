import { useState } from 'react'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { cn } from '@/lib/utils'
import { clock } from './recurrence'

const HOURS = Array.from({ length: 24 }, (_, i) => i)
const MINUTES = Array.from({ length: 12 }, (_, i) => i * 5)

function Column({ label, values, value, onPick }: { label: string; values: number[]; value: number; onPick: (v: number) => void }) {
  // A minute off the five-minute grid (from a cron Claude wrote) still shows, in its place.
  const list = values.includes(value) ? values : [...values, value].sort((a, b) => a - b)
  return (
    <div role="listbox" aria-label={label} className="flex max-h-56 w-14 flex-col gap-0.5 overflow-y-auto p-1">
      {list.map((v) => (
        <button
          key={v}
          type="button"
          role="option"
          aria-selected={v === value}
          ref={(el) => void (v === value && el?.scrollIntoView({ block: 'center' }))}
          onClick={() => onPick(v)}
          className={cn('squircle pressable rounded-md py-1 font-mono text-xs tabular', v === value ? 'bg-ink text-paper' : 'hover:bg-paper-2')}
        >
          {String(v).padStart(2, '0')}
        </button>
      ))}
    </div>
  )
}

/** Hour and minute from two short columns; no native time input. */
export function TimePicker({ hour, minute, onChange, hourless }: { hour: number; minute: number; onChange: (hour: number, minute: number) => void; hourless?: boolean }) {
  const [open, setOpen] = useState(false)
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={hourless ? 'Minute past the hour' : 'Time'}
          className={cn('squircle pressable inline-flex h-8 items-center rounded-md bg-paper-2 px-2.5 font-mono text-xs tabular hover:bg-paper-3', open && 'bg-paper-3')}
        >
          {hourless ? `:${String(minute).padStart(2, '0')}` : clock(hour, minute)}
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" sideOffset={6} className="squircle flex w-auto divide-x divide-hairline rounded-lg border-hairline bg-paper p-0 shadow-none">
        {!hourless && <Column label="Hour" values={HOURS} value={hour} onPick={(h) => onChange(h, minute)} />}
        <Column label="Minute" values={MINUTES} value={minute} onPick={(m) => (onChange(hour, m), setOpen(false))} />
      </PopoverContent>
    </Popover>
  )
}
