import { AnimatePresence, motion } from 'motion/react'
import { useState } from 'react'
import IconAgent from '~icons/solar/cpu-bolt-bold-duotone'
import IconAdd from '~icons/solar/add-circle-bold-duotone'
import { EmptyState } from '@/components/EmptyState'
import { actionButton } from '@/components/HoldButton'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { api, apiError } from '@/lib/api'
import { compact } from '@/lib/format'
import { cn } from '@/lib/utils'
import { send, useCall, type Agent, type Item } from '../model'
import { AgentAvatar } from './AgentAvatar'
import { AgentEditor } from './AgentEditor'

const ease = [0.23, 1, 0.32, 1] as const
const item = 'items-start gap-2.5 rounded-md py-1.5 pr-2.5 pl-2 focus:bg-paper-2'

/** Starting points offered by the Add menu; the server fills in their prompts and tools. */
const PRESETS = [
  { preset: 'fullstack', name: 'Fullstack', detail: 'Fixes bugs and builds small features, opens a pull request' },
  { preset: 'reviewer', name: 'Code reviewer', detail: 'Reviews pull requests and reports findings; changes nothing' },
  { preset: 'marketing', name: 'Marketing', detail: 'Writes copy, announcements and content plans' },
]

/** A workspace's agents: one row each, opening into its editor, and an Add menu of presets. */
export function AgentList({ workspaceId, agents, folders, items }: { workspaceId: string; agents: Agent[]; folders: string[]; items: Item[] }) {
  const [open, setOpen] = useState<string>()
  const add = useCall((body: Record<string, unknown>) => api<Agent>(`/api/workspaces/${workspaceId}/agents`, send('POST', body)))
  const create = (body: Record<string, unknown>) => add.mutate(body, { onSuccess: (a) => setOpen(a.id) })
  const busy = (id: string) => items.filter((t) => t.assignee === id && (t.status === 'running' || t.status === 'waiting')).length

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <p className="flex-1 text-2xs text-ink-3">Agents run tasks in their own sessions. Branches and pull requests are theirs to make; merging and deploying wait for you.</p>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button type="button" className={actionButton} disabled={add.isPending}>
              <IconAdd className="size-3.5" />
              Add agent
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" sideOffset={6} className="squircle min-w-72 rounded-lg border-hairline bg-paper p-1 shadow-none duration-150 ease-out data-[state=closed]:duration-100">
            {PRESETS.map((p) => (
              <DropdownMenuItem key={p.preset} className={item} onSelect={() => create({ preset: p.preset })}>
                <IconAgent className="mt-0.5 size-4 text-ink-3" aria-hidden />
                <span className="flex min-w-0 flex-col">
                  <span className="text-xs font-medium">{p.name}</span>
                  <span className="text-2xs text-ink-3">{p.detail}</span>
                </span>
              </DropdownMenuItem>
            ))}
            <DropdownMenuSeparator className="bg-hairline" />
            <DropdownMenuItem className={item} onSelect={() => create({ name: 'New agent', tools: ['Read', 'Grep', 'Glob'] })}>
              <IconAdd className="mt-0.5 size-4 text-ink-3" aria-hidden />
              <span className="text-xs font-medium">Blank agent</span>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      {add.isError && <p className="text-2xs text-error">{apiError(add.error)}</p>}

      {agents.length === 0 && (
        <EmptyState icon={IconAgent} hue={290} title="No agents yet" className="py-10">
          Add one from a preset: a fullstack engineer, a code reviewer or a marketer.
        </EmptyState>
      )}

      <ul className="space-y-0.5">
        {agents.map((a) => {
          const isOpen = open === a.id
          const running = busy(a.id)
          return (
            <li key={a.id} className={cn('squircle rounded-md transition-colors duration-150', isOpen && 'bg-paper-2')}>
              <button
                type="button"
                aria-expanded={isOpen}
                onClick={() => setOpen(isOpen ? undefined : a.id)}
                className="pressable flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-left outline-none hover:bg-paper-2 focus-visible:bg-paper-2"
              >
                <AgentAvatar agent={a} size="sm" className={cn(!a.enabled && 'opacity-50 grayscale')} />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className={cn('truncate text-xs font-medium', !a.enabled && 'text-ink-3')}>{a.name}</span>
                  <span className="truncate text-2xs text-ink-3">{a.enabled ? a.role || 'No role yet' : 'Off'}</span>
                </span>
                {running > 0 && (
                  <span className="flex shrink-0 items-center gap-1.5 text-2xs text-ink-2">
                    <span className="size-1.5 rounded-full bg-running" aria-hidden />
                    {running} running
                  </span>
                )}
                <span className="shrink-0 text-2xs text-ink-3 tabular">
                  {compact(a.usedToday)} / {compact(a.dailyTokens)}
                </span>
              </button>
              <AnimatePresence initial={false}>
                {isOpen && (
                  <motion.div
                    initial={{ opacity: 0, transform: 'translateY(-4px)' }}
                    animate={{ opacity: 1, transform: 'translateY(0px)' }}
                    exit={{ opacity: 0, transition: { duration: 0.08 } }}
                    transition={{ duration: 0.18, ease }}
                  >
                    <AgentEditor agent={a} folders={folders} />
                  </motion.div>
                )}
              </AnimatePresence>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
