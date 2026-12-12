import IconNew from '~icons/solar/add-square-bold-duotone'
import IconWorkspace from '~icons/solar/layers-bold-duotone'
import { EmptyState } from '@/components/EmptyState'
import { actionButton } from '@/components/HoldButton'
import { cn } from '@/lib/utils'
import type { WorkspaceCard as Card } from '../model'
import { QueueBar } from './QueueBar'
import { WorkspaceCard } from './WorkspaceCard'

/** The tile that opens the new-workspace form: the grid's last cell, dashed so it never reads as a workspace. */
function NewTile({ onNew }: { onNew: () => void }) {
  return (
    <button
      type="button"
      onClick={onNew}
      className="squircle pressable flex min-h-44 flex-col items-center justify-center gap-2 @max-md:min-h-16 @max-md:flex-row rounded-xl border border-dashed border-hairline text-xs font-medium text-ink-3 outline-none transition-colors duration-150 hover:bg-paper-2 hover:text-ink focus-visible:ring-2 focus-visible:ring-ink-3/50"
    >
      <IconNew className="size-6" />
      New workspace
    </button>
  )
}

/**
 * The Workspaces home: every workspace as a card, the agent queue that serves
 * all of them in the header, and a tile to make a new one. Loading keeps the
 * grid's shape; an error stays where the cards would be, with Retry.
 */
export function WorkspaceGrid({ workspaces, loading, error, onRetry, onOpen, onNew }: {
  workspaces: Card[]
  loading: boolean
  error?: string
  onRetry: () => void
  onOpen: (id: string) => void
  onNew: () => void
}) {
  const needYou = workspaces.reduce((n, w) => n + w.needsYou, 0)
  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-6xl space-y-6 px-6 py-6 @max-md:px-4">
        <header className="flex flex-wrap items-end gap-x-8 gap-y-4">
          <div className="min-w-0 flex-1 space-y-1">
            <h1 className="text-xl font-semibold">Workspaces</h1>
            <p className="text-xs text-ink-3">
              {loading || error
                ? 'Products, their agents and their inbox.'
                : `${workspaces.length} workspace${workspaces.length === 1 ? '' : 's'}${needYou ? `, ${needYou} thing${needYou === 1 ? '' : 's'} waiting on you` : ''}`}
            </p>
          </div>
          <QueueBar className="flex flex-wrap items-center gap-x-4 gap-y-2 space-y-0 @max-md:w-full" />
        </header>

        {error ? (
          <div className="squircle flex items-center gap-3 rounded-xl bg-paper-2 p-4">
            <p className="flex-1 text-xs text-error">Could not read workspaces. {error}</p>
            <button type="button" className={actionButton} onClick={onRetry}>
              Retry
            </button>
          </div>
        ) : loading ? (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(16rem,1fr))] gap-3" aria-busy>
            {[0, 1, 2].map((i) => (
              <div key={i} className="squircle min-h-44 rounded-xl bg-paper-2 motion-safe:animate-pulse" />
            ))}
          </div>
        ) : workspaces.length === 0 ? (
          <div className="flex min-h-[50vh] flex-col items-center justify-center gap-1">
            <EmptyState icon={IconWorkspace} hue={20} title="Make your first workspace" className="flex-none">
              A workspace groups the folders of one product (its web app and its mobile app) with the agents, tasks and inbox that work on it.
            </EmptyState>
            <button type="button" onClick={onNew} className={cn(actionButton, 'bg-ink text-paper hover:bg-ink/90')}>
              <IconNew className="size-3.5" />
              New workspace
            </button>
          </div>
        ) : (
          <ul className="grid grid-cols-[repeat(auto-fill,minmax(16rem,1fr))] gap-3">
            {workspaces.map((w) => (
              <li key={w.id} className="grid">
                <WorkspaceCard workspace={w} onOpen={() => onOpen(w.id)} />
              </li>
            ))}
            <li className="grid">
              <NewTile onNew={onNew} />
            </li>
          </ul>
        )}
      </div>
    </div>
  )
}
