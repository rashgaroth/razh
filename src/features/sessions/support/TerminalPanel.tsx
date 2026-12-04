import { useState } from 'react'
import IconDown from '~icons/solar/alt-arrow-down-bold-duotone'
import IconTerminal from '~icons/solar/programming-bold-duotone'
import { EmptyState } from '@/components/EmptyState'
import { commandHint } from '../blocks/shell'
import { Terminal } from '../blocks/Terminal'
import { cn } from '@/lib/utils'
import { STATUS, type Proc } from './procs'

function Row({ proc, selected, onSelect }: { proc: Proc; selected: boolean; onSelect: () => void }) {
  const running = proc.status === 'running'
  return (
    <li>
      <button
        type="button"
        onClick={onSelect}
        aria-current={selected || undefined}
        className={cn(
          'pressable flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left transition-colors duration-150',
          selected ? 'bg-paper-3' : 'hover:bg-paper-2',
        )}
      >
        <span className="relative grid size-2 shrink-0 place-items-center" aria-hidden>
          {running && <span className="absolute inset-0 rounded-full bg-running motion-safe:animate-[breathe_2.4s_var(--ease-in-out)_infinite]" />}
          <span className={cn('size-1.5 rounded-full', STATUS[proc.status].dot)} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-xs font-medium">{proc.title}</span>
          <span className="block truncate font-mono text-2xs text-ink-3">{commandHint(proc.command)}</span>
        </span>
        <span className={cn('shrink-0 text-2xs tabular', proc.status === 'failed' ? 'text-error' : 'text-ink-3')}>{proc.meta}</span>
      </button>
    </li>
  )
}

/**
 * The context column's Terminal tab: every command the agent has running,
 * foreground calls first, then background shells such as dev servers, with
 * the picked one's output filling the rest of the column as a live log.
 * Ended shells fold away under the running ones.
 */
export function TerminalPanel({ running, ended }: { running: Proc[]; ended: Proc[] }) {
  const [picked, setPicked] = useState<string>()
  const [showEnded, setShowEnded] = useState(false)
  const all = [...running, ...ended]
  // The pick holds while its command is listed; otherwise the newest running one shows.
  const current = all.find((p) => p.id === picked) ?? running.at(-1) ?? ended[0]

  if (!current) {
    return (
      <EmptyState icon={IconTerminal} hue={180} title="No commands yet">
        Commands the agent runs show here with their live output: dev servers, watchers, tests and builds.
      </EmptyState>
    )
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="max-h-[40%] shrink-0 overflow-y-auto border-b border-hairline p-1.5">
        {running.length > 0 && (
          <ul>
            {running.map((p) => (
              <Row key={p.id} proc={p} selected={p.id === current.id} onSelect={() => setPicked(p.id)} />
            ))}
          </ul>
        )}
        {ended.length > 0 && (
          <>
            <button
              type="button"
              onClick={() => setShowEnded((v) => !v)}
              aria-expanded={showEnded}
              className="pressable flex w-full items-center gap-1.5 px-2.5 py-1.5 text-2xs text-ink-3 transition-colors duration-150 hover:text-ink"
            >
              <IconDown className={cn('size-3 transition-transform duration-200 ease-out', !showEnded && '-rotate-90')} aria-hidden />
              {ended.length} ended
            </button>
            {showEnded && (
              <ul>
                {ended.map((p) => (
                  <Row key={p.id} proc={p} selected={p.id === current.id} onSelect={() => setPicked(p.id)} />
                ))}
              </ul>
            )}
          </>
        )}
      </div>
      <div className="min-h-0 flex-1 p-3">
        <Terminal
          key={current.id}
          fill
          command={current.command}
          running={current.status === 'running'}
          result={current.output === undefined ? undefined : { content: current.output, is_error: current.status === 'failed' }}
        />
      </div>
    </div>
  )
}
