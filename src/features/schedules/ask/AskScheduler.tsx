import { useState } from 'react'
import IconSend from '~icons/solar/arrow-up-bold'
import IconAlarm from '~icons/solar/alarm-bold-duotone'
import { cn } from '@/lib/utils'
import { useStartAsk } from './start'

/** The compact Ask field atop the schedule list: a new talk with Scheduler. */
export function AskScheduler({ value, onChange, onStart }: { value: string; onChange: (v: string) => void; onStart: (sessionId: string) => void }) {
  const ask = useStartAsk(onStart)
  const [focused, setFocused] = useState(false)
  const send = () => ask.start(value) && onChange('')

  return (
    <div
      className={cn(
        'squircle flex items-start gap-2 rounded-lg bg-paper-2 px-2.5 py-2 ring-ink-3/0 transition-[box-shadow] duration-150',
        focused && 'ring-1 ring-ink-3/40',
      )}
    >
      <IconAlarm className="mt-0.5 size-4 shrink-0 text-ink-3" />
      <textarea
        value={value}
        rows={1}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault()
            send()
          }
        }}
        placeholder="Ask Scheduler for a new schedule"
        aria-label="Ask Scheduler"
        className="field-sizing-content max-h-32 min-w-0 flex-1 resize-none bg-transparent text-xs leading-relaxed outline-none placeholder:text-ink-3"
      />
      <button
        type="button"
        onClick={send}
        disabled={!value.trim() || !ask.ready}
        aria-label="Ask"
        className="squircle pressable grid size-6 shrink-0 place-items-center rounded-md bg-ink text-paper transition-opacity duration-150 disabled:opacity-30"
      >
        <IconSend className="size-3.5" />
      </button>
    </div>
  )
}
