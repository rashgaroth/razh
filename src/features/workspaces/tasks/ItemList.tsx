import { useState } from 'react'
import IconNotes from '~icons/solar/notes-bold-duotone'
import IconTasks from '~icons/solar/checklist-minimalistic-bold-duotone'
import { EmptyState } from '@/components/EmptyState'
import { GROUPS, type Agent, type Item } from '../model'
import { ItemComposer } from './ItemComposer'
import { ItemRow } from './ItemRow'

/**
 * A workspace's tasks, grouped by what they need (Dwi first, then agents at
 * work, then the rest), or its notes, newest first. Each row opens in place.
 */
export function ItemList({ workspaceId, kind, items, agents, openChat, onOpenChat }: {
  workspaceId: string
  kind: Item['kind']
  items: Item[]
  agents: Agent[]
  openChat?: string
  onOpenChat: (sessionId: string) => void
}) {
  const [open, setOpen] = useState<string>()
  const mine = items.filter((i) => i.kind === kind)
  const groups = kind === 'task' ? GROUPS.map((g) => ({ ...g, items: mine.filter(g.has) })).filter((g) => g.items.length) : [{ key: 'notes', label: '', items: mine }]

  return (
    <div className="space-y-5">
      <ItemComposer workspaceId={workspaceId} kind={kind} agents={agents} />
      {mine.length === 0 && (
        <EmptyState icon={kind === 'task' ? IconTasks : IconNotes} hue={kind === 'task' ? 155 : 70} title={kind === 'task' ? 'No tasks yet' : 'No notes yet'} className="py-10">
          {kind === 'task' ? 'Add one above, or let the inbox turn messages into tasks.' : 'Decisions, dates and links worth keeping land here.'}
        </EmptyState>
      )}
      {groups.map((g) => (
        <section key={g.key}>
          {g.label && (
            <h3 className="flex items-center px-2 pb-1 text-2xs font-medium tracking-wide text-ink-3 uppercase">
              <span>{g.label}</span>
              <span className="ml-auto tabular">{g.items.length}</span>
            </h3>
          )}
          <ul className="space-y-0.5">
            {g.items.map((item) => (
              <ItemRow
                key={item.id}
                item={item}
                agents={agents}
                open={open === item.id}
                active={!!item.sessionId && item.sessionId === openChat}
                onToggle={() => setOpen(open === item.id ? undefined : item.id)}
                onOpenChat={onOpenChat}
              />
            ))}
          </ul>
        </section>
      ))}
    </div>
  )
}
