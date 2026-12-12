import { motion } from 'motion/react'
import { lazy, Suspense, useId, useState, type ReactNode } from 'react'
import IconClose from '~icons/solar/close-linear'
import IconShell from '~icons/solar/command-bold-duotone'
import IconTerminal from '~icons/solar/programming-bold-duotone'
import { EmptyState } from '@/components/EmptyState'
import { cn } from '@/lib/utils'
import { Terminal } from '../../blocks/Terminal'
import { useDismissed } from './dismissed'
import { STATUS, type Proc } from './procs'

// xterm loads only when a shell is first shown.
const ShellView = lazy(() => import('./ShellView'))

const SHELL = 'shell'

function Tab({ id, selected, pill, onSelect, children }: { id: string; selected: boolean; pill: string; onSelect: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      role="tab"
      id={`term-tab-${id}`}
      aria-selected={selected}
      onClick={onSelect}
      className={cn(
        'pressable relative flex h-7 max-w-44 shrink-0 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium transition-colors duration-150',
        selected ? 'text-paper' : 'text-ink-3 hover:text-ink',
      )}
    >
      {selected && <motion.span layoutId={pill} transition={{ type: 'spring', duration: 0.35, bounce: 0.12 }} className="squircle absolute inset-0 rounded-md bg-ink" />}
      <span className="relative flex min-w-0 items-center gap-1.5">{children}</span>
    </button>
  )
}

/**
 * The context column's Terminal tab: the session's own shell first, then a
 * tab per command of Claude's worth watching. A foreground command (tests, a
 * build) has a tab while it runs; a background one (a dev server) keeps its
 * tab after it ends, with its last output, until closed.
 */
export function TerminalPanel({ sessionId, cwd, running, ended }: { sessionId?: string; cwd?: string; running: Proc[]; ended: Proc[] }) {
  const pill = useId()
  const [picked, setPicked] = useState(SHELL)
  const dismissed = useDismissed((s) => s.ids)
  const dismiss = useDismissed((s) => s.add)
  const closable = ended.filter((p) => !dismissed[p.id])
  const procs = [...running, ...closable]
  // The pick holds while its tab exists; a new command never takes focus from the shell.
  const current = procs.find((p) => p.id === picked)
  const onShell = !current

  if (!sessionId || !cwd) {
    return (
      <EmptyState icon={IconTerminal} hue={180} title="No folder">
        A shell opens in the session's folder once it has one.
      </EmptyState>
    )
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div role="tablist" aria-label="Terminals" className="flex shrink-0 items-center gap-0.5 overflow-x-auto border-b border-hairline px-2 py-1.5">
        <Tab id={SHELL} selected={onShell} pill={pill} onSelect={() => setPicked(SHELL)}>
          <IconShell className="size-3.5 shrink-0" aria-hidden />
          Shell
        </Tab>
        {procs.map((p) => {
          const live = p.status === 'running'
          return (
            <span key={p.id} className="group relative flex shrink-0 items-center">
              <Tab id={p.id} selected={p.id === current?.id} pill={pill} onSelect={() => setPicked(p.id)}>
                <span className="relative grid size-2 shrink-0 place-items-center" aria-hidden>
                  {live && <span className="absolute inset-0 rounded-full bg-running motion-safe:animate-[breathe_2.4s_var(--ease-in-out)_infinite]" />}
                  <span className={cn('size-1.5 rounded-full', STATUS[p.status].dot)} />
                </span>
                <span className="truncate">{p.title}</span>
                <span className="sr-only">, {STATUS[p.status].label}</span>
                {!live && <span className="w-3.5 shrink-0" aria-hidden />}
              </Tab>
              {!live && (
                <button
                  type="button"
                  onClick={() => {
                    dismiss(p.id)
                    if (p.id === current?.id) setPicked(SHELL)
                  }}
                  aria-label={`Close ${p.title}`}
                  className={cn(
                    'pressable absolute right-1 grid size-4 place-items-center rounded transition-colors duration-150',
                    p.id === current?.id ? 'text-paper/70 hover:text-paper' : 'text-ink-3 hover:bg-paper-3 hover:text-ink',
                  )}
                >
                  <IconClose className="size-3" />
                </button>
              )}
            </span>
          )
        })}
      </div>
      {/* The shell stays mounted under a command's tab, so switching back neither replays nor refits. */}
      <div role="tabpanel" aria-labelledby={`term-tab-${SHELL}`} hidden={!onShell} className="min-h-0 flex-1 flex-col pt-1 [&:not([hidden])]:flex">
        <Suspense fallback={<div className="mx-3 my-3 flex-1 rounded-lg bg-term" />}>
          <ShellView sessionId={sessionId} cwd={cwd} />
        </Suspense>
      </div>
      {current && (
        <div role="tabpanel" aria-labelledby={`term-tab-${current.id}`} className="min-h-0 flex-1 p-3">
          <Terminal
            key={current.id}
            fill
            command={current.command}
            running={current.status === 'running'}
            result={current.output === undefined ? undefined : { content: current.output, is_error: current.status === 'failed' }}
          />
        </div>
      )}
    </div>
  )
}
