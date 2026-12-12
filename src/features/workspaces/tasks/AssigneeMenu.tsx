import type { ReactNode } from 'react'
import IconAgent from '~icons/solar/cpu-bolt-bold-duotone'
import IconNobody from '~icons/solar/user-block-rounded-bold-duotone'
import IconDwi from '~icons/solar/user-rounded-bold-duotone'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { cn } from '@/lib/utils'
import { DWI, type Agent } from '../model'

const item = 'items-start gap-2.5 rounded-md py-1.5 pr-2.5 pl-2 focus:bg-paper-2'

/** The icon for who has an item: Dwi, an agent, or nobody. */
export function AssigneeIcon({ assignee, className }: { assignee: string | null; className?: string }) {
  const Icon = !assignee ? IconNobody : assignee === DWI ? IconDwi : IconAgent
  return <Icon className={cn('size-3.5 shrink-0', className)} aria-hidden />
}

/** Picks who has an item: Dwi, one of the workspace's agents, or nobody. `children` is the trigger. */
export function AssigneeMenu({ agents, value, onChange, children }: { agents: Agent[]; value: string | null; onChange: (assignee: string | null) => void; children: ReactNode }) {
  const pick = (v: string | null) => () => v !== value && onChange(v)
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>{children}</DropdownMenuTrigger>
      <DropdownMenuContent align="start" sideOffset={6} className="squircle min-w-60 rounded-lg border-hairline bg-paper p-1 shadow-none duration-150 ease-out data-[state=closed]:duration-100">
        <DropdownMenuItem className={item} onSelect={pick(DWI)}>
          <AssigneeIcon assignee={DWI} className="mt-0.5 text-ink-3" />
          <span className="text-xs font-medium">Dwi</span>
        </DropdownMenuItem>
        {agents.map((a) => (
          <DropdownMenuItem key={a.id} className={item} onSelect={pick(a.id)} disabled={!a.enabled}>
            <AssigneeIcon assignee={a.id} className="mt-0.5 text-ink-3" />
            <span className="flex min-w-0 flex-col">
              <span className="text-xs font-medium">{a.name}</span>
              <span className="truncate text-2xs text-ink-3">{a.enabled ? a.role || 'Agent' : 'Turned off'}</span>
            </span>
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator className="bg-hairline" />
        <DropdownMenuItem className={item} onSelect={pick(null)}>
          <AssigneeIcon assignee={null} className="mt-0.5 text-ink-3" />
          <span className="text-xs">Nobody</span>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
