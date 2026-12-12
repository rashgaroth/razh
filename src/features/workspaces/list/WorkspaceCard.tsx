import { projectName } from '@/lib/format'
import { cn } from '@/lib/utils'
import { IconTile } from '../IconPicker'
import type { WorkspaceCard as Card } from '../model'

/**
 * One workspace on the grid: its icon, name and description, then its folders.
 * Live state sits in the top corner (agents working, things that need Dwi),
 * so a card that needs attention reads differently from a quiet one.
 */
export function WorkspaceCard({ workspace: w, onOpen }: { workspace: Card; onOpen: () => void }) {
  const description = w.description || (w.guideState === 'generating' ? 'Reading the folders…' : '')
  return (
    <button
      type="button"
      onClick={onOpen}
      className={cn(
        'group squircle pressable relative flex min-h-44 flex-col items-start gap-3 rounded-xl bg-paper-2 p-4 text-left outline-none',
        'transition-colors duration-150 hover:bg-paper-3 focus-visible:ring-2 focus-visible:ring-ink-3/50',
      )}
    >
      <span className="flex w-full items-start gap-2">
        <IconTile icon={w.icon} />
        <span className="ml-auto flex items-center gap-1.5">
          {w.running > 0 && (
            <span className="flex items-center gap-1.5 rounded-full bg-paper px-2 py-0.5 text-2xs text-ink-2">
              <span className="relative grid size-2 place-items-center" aria-hidden>
                <span className="absolute inset-0 rounded-full bg-running motion-safe:animate-[breathe_2.4s_var(--ease-in-out)_infinite]" />
                <span className="size-1.5 rounded-full bg-running" />
              </span>
              {w.running} working
            </span>
          )}
          {w.needsYou > 0 && (
            <span className="rounded-full bg-badge px-2 py-0.5 text-2xs font-semibold text-badge-fg tabular">{w.needsYou} need you</span>
          )}
        </span>
      </span>
      <span className="w-full min-w-0 space-y-1">
        <span className="block truncate text-sm font-semibold">{w.name}</span>
        <span className={cn('line-clamp-2 block text-xs leading-relaxed', description ? 'text-ink-2' : 'text-ink-3')}>{description || 'No description yet.'}</span>
      </span>
      <span className="mt-auto flex w-full min-w-0 items-center gap-2 text-2xs text-ink-3">
        <span className="min-w-0 truncate font-mono">{w.folders.map((f) => projectName(f)).join(' + ')}</span>
        <span className="ml-auto shrink-0 tabular">
          {w.agents} agent{w.agents === 1 ? '' : 's'}
          {w.toSort > 0 && ` · ${w.toSort} to sort`}
        </span>
      </span>
    </button>
  )
}
