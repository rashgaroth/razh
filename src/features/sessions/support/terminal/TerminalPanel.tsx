import { lazy, Suspense, useId, useState } from 'react'
import IconShell from '~icons/solar/command-bold-duotone'
import IconTerminal from '~icons/solar/programming-bold-duotone'
import { EmptyState } from '@/components/EmptyState'
import { PillTab, RunTab } from '@/components/PillTab'
import { Terminal } from '../../blocks/Terminal'
import { useDismissed } from './dismissed'
import type { Proc } from './procs'

// xterm loads only when a shell is first shown.
const ShellView = lazy(() => import('./ShellView'))

const SHELL = 'shell'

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
        <PillTab id={`term-tab-${SHELL}`} selected={onShell} pill={pill} onSelect={() => setPicked(SHELL)}>
          <IconShell className="size-3.5 shrink-0" aria-hidden />
          Shell
        </PillTab>
        {procs.map((p) => (
          <RunTab
            key={p.id}
            id={`term-tab-${p.id}`}
            selected={p.id === current?.id}
            pill={pill}
            state={p.status}
            title={p.title}
            onSelect={() => setPicked(p.id)}
            onClose={() => {
              dismiss(p.id)
              if (p.id === current?.id) setPicked(SHELL)
            }}
          />
        ))}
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
