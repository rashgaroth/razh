import { useState } from 'react'
import IconPlay from '~icons/solar/play-bold'
import { actionButton } from '@/components/HoldButton'
import { api, apiError } from '@/lib/api'
import { cn } from '@/lib/utils'
import { assigneeName, DWI, send, useCall, type Agent, type Item } from '../model'
import { AssigneeIcon, AssigneeMenu } from './AssigneeMenu'

/**
 * The line that adds a task or a note: a title, who has it, Enter to add.
 * A task given to an agent can also be added and started at once.
 */
export function ItemComposer({ workspaceId, kind, agents }: { workspaceId: string; kind: Item['kind']; agents: Agent[] }) {
  const [title, setTitle] = useState('')
  const [assignee, setAssignee] = useState<string | null>(kind === 'task' ? DWI : null)
  const add = useCall((body: Record<string, unknown>) => api<Item>(`/api/workspaces/${workspaceId}/items`, send('POST', body)))
  const toAgent = kind === 'task' && !!assignee && assignee !== DWI
  const submit = (run: boolean) => {
    if (!title.trim() || add.isPending) return
    add.mutate({ kind, title: title.trim(), body: '', assignee, run }, { onSuccess: () => setTitle('') })
  }

  return (
    <div className="space-y-1.5">
      <div className="squircle flex items-center gap-1 rounded-md bg-paper-2 p-1 ring-ink-3/0 transition-[box-shadow] duration-150 focus-within:ring-1 focus-within:ring-ink-3/40">
        <input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              submit(false)
            }
            if (e.key === 'Escape') setTitle('')
          }}
          placeholder={kind === 'task' ? 'Add a task' : 'Add a note'}
          aria-label={kind === 'task' ? 'New task title' : 'New note title'}
          maxLength={160}
          className="h-7 min-w-0 flex-1 bg-transparent px-2 text-xs outline-none placeholder:text-ink-3"
        />
        <AssigneeMenu agents={agents} value={assignee} onChange={setAssignee}>
          <button
            type="button"
            aria-label={`Assigned to ${assigneeName(assignee, agents)}. Change`}
            className="squircle pressable inline-flex h-7 max-w-40 shrink-0 items-center gap-1.5 rounded-md px-2 text-2xs text-ink-2 transition-colors duration-150 hover:bg-paper-3 data-[state=open]:bg-paper-3"
          >
            <AssigneeIcon assignee={assignee} className="text-ink-3" />
            <span className="truncate">{assigneeName(assignee, agents)}</span>
          </button>
        </AssigneeMenu>
        {toAgent && (
          <button
            type="button"
            onClick={() => submit(true)}
            disabled={!title.trim() || add.isPending}
            className={cn(actionButton, 'h-7 shrink-0 bg-ink px-2.5 text-paper hover:bg-ink/90')}
          >
            <IconPlay className="size-3" />
            Add and run
          </button>
        )}
      </div>
      {add.isError && <p className="text-2xs text-error">{apiError(add.error)}</p>}
    </div>
  )
}
