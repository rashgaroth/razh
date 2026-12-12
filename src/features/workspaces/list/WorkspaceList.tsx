import { motion } from 'motion/react'
import IconNew from '~icons/solar/add-square-bold-duotone'
import IconWorkspace from '~icons/solar/layers-bold-duotone'
import { EmptyState } from '@/components/EmptyState'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { projectName } from '@/lib/format'
import { cn } from '@/lib/utils'
import type { Workspace } from '../model'
import { QueueBar } from './QueueBar'

function Pill() {
  return <motion.span layoutId="workspaces-active" transition={{ type: 'spring', duration: 0.35, bounce: 0.12 }} className="squircle absolute inset-0 rounded-md bg-ink" />
}

/** The left pane: every workspace with its folders, a new-workspace button, and the agent queue at the foot. */
export function WorkspaceList({
  workspaces,
  loading,
  error,
  selected,
  creating,
  onSelect,
  onNew,
}: {
  workspaces: Workspace[]
  loading: boolean
  error?: string
  selected?: string
  /** The new-workspace form is open in the middle pane. */
  creating: boolean
  onSelect: (id: string) => void
  onNew: () => void
}) {
  return (
    <div className="flex h-full flex-col">
      <div className="mx-3 mt-3 mb-2 flex h-8 items-center gap-1.5">
        <h2 className="flex-1 px-1 text-xs font-semibold">Workspaces</h2>
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              onClick={onNew}
              aria-label="New workspace"
              aria-pressed={creating}
              className="squircle pressable grid size-8 shrink-0 place-items-center rounded-md bg-paper-2 text-ink-3 transition-colors duration-150 hover:bg-paper-3 hover:text-ink aria-pressed:bg-ink aria-pressed:text-paper"
            >
              <IconNew className="size-4" />
            </button>
          </TooltipTrigger>
          <TooltipContent side="bottom">New workspace</TooltipContent>
        </Tooltip>
      </div>

      <div className="flex-1 overflow-y-auto px-2 pb-3">
        {loading && <p className="px-2 py-6 text-xs text-ink-3">Reading workspaces…</p>}
        {error && <p className="px-2 py-6 text-xs text-error">Could not read workspaces. {error}</p>}
        {!loading && !error && workspaces.length === 0 && (
          <EmptyState icon={IconWorkspace} hue={20} title="No workspaces yet">
            A workspace groups up to three project folders, with their agents, tasks and inbox.
          </EmptyState>
        )}
        <ul className="space-y-0.5">
          {workspaces.map((w) => {
            const active = w.id === selected
            return (
              <li key={w.id}>
                <button
                  type="button"
                  onClick={() => onSelect(w.id)}
                  aria-current={active ? 'true' : undefined}
                  className={cn(
                    'pressable relative flex w-full flex-col gap-0.5 rounded-md px-2 py-1.5 text-left outline-none',
                    'hover:bg-paper-2 focus-visible:bg-paper-2',
                    active && 'text-paper hover:bg-transparent focus-visible:bg-transparent',
                  )}
                >
                  {active && <Pill />}
                  <span className="relative truncate text-xs font-medium">{w.name}</span>
                  <span className={cn('relative truncate font-mono text-2xs', active ? 'text-paper/70' : 'text-ink-3')}>
                    {w.folders.map((f) => projectName(f)).join(' + ')}
                  </span>
                </button>
              </li>
            )
          })}
        </ul>
      </div>

      <QueueBar />
    </div>
  )
}
