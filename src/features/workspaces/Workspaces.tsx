import { useEffect, useState } from 'react'
import IconWorkspace from '~icons/solar/layers-bold-duotone'
import { EmptyState } from '@/components/EmptyState'
import { actionButton } from '@/components/HoldButton'
import { listen } from '@/lib/ws'
import type { ChatPick } from './chat/ChatTab'
import { NewWorkspace } from './detail/NewWorkspace'
import { WorkspaceDetail, type Tab } from './detail/WorkspaceDetail'
import { WorkspaceGrid } from './list/WorkspaceGrid'
import { useWorkspace, useWorkspaceEvents, useWorkspaces } from './model'

/**
 * Workspaces: a grid of workspace cards, and one workspace at a time with its
 * tabs. `selected` comes from the URL, so Back and a reload land where Dwi was.
 * The page is a size container: the grid's columns, the header and the Chat
 * tab's two panes follow the pane's width, not the window's.
 */
export function Workspaces({ selected, onSelect }: { selected?: string; onSelect: (id?: string) => void }) {
  useWorkspaceEvents()
  const list = useWorkspaces()
  const current = useWorkspace(selected)
  const [creating, setCreating] = useState(false)
  const [tab, setTab] = useState<Tab>('chat')
  const [pick, setPick] = useState<ChatPick>({})

  // Another workspace starts on Chat with nothing picked.
  const [shownFor, setShownFor] = useState(selected)
  if (shownFor !== selected) {
    setShownFor(selected)
    setCreating(false)
    setTab('chat')
    setPick({})
  }

  // `/clear` inside the open chat continues in a new session; the pane follows it.
  useEffect(
    () =>
      listen((e) => {
        if (e.type === 'moved' && e.sessionId === pick.sessionId) setPick((p) => ({ ...p, sessionId: e.to }))
      }),
    [pick.sessionId],
  )

  let body
  if (creating)
    body = (
      <NewWorkspace
        onCancel={() => setCreating(false)}
        onCreated={(id) => {
          setCreating(false)
          onSelect(id)
        }}
      />
    )
  else if (!selected)
    body = (
      <WorkspaceGrid
        workspaces={list.data ?? []}
        loading={list.isPending}
        error={list.error?.message}
        onRetry={() => void list.refetch()}
        onOpen={onSelect}
        onNew={() => setCreating(true)}
      />
    )
  else if (current.data)
    body = <WorkspaceDetail workspace={current.data} tab={tab} onTab={setTab} pick={pick} onPick={setPick} onBack={() => onSelect(undefined)} onRemoved={() => onSelect(undefined)} />
  else if (current.isError)
    body = (
      <div className="flex h-full flex-col items-center justify-center gap-1">
        <EmptyState icon={IconWorkspace} hue={20} title="This workspace is not here" className="flex-none">
          {current.error.message}
        </EmptyState>
        <button type="button" className={actionButton} onClick={() => onSelect(undefined)}>
          All workspaces
        </button>
      </div>
    )
  else body = <div className="h-full motion-safe:animate-pulse" aria-busy />

  return <div className="@container h-full">{body}</div>
}
