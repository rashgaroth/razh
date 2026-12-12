import { useQuery } from '@tanstack/react-query'
import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useState } from 'react'
import { useDefaultLayout } from 'react-resizable-panels'
import IconChat from '~icons/solar/chat-round-dots-bold-duotone'
import IconWorkspace from '~icons/solar/layers-bold-duotone'
import { EmptyState } from '@/components/EmptyState'
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from '@/components/ui/resizable'
import { SessionView } from '@/features/sessions/chat/SessionView'
import { ContextRing } from '@/features/sessions/support/ContextRing'
import { useSessionContext } from '@/features/sessions/support/useSessionContext'
import { useSessionTimeline } from '@/features/sessions/useSessionTimeline'
import { api } from '@/lib/api'
import type { SessionRow } from '@/lib/types'
import { listen } from '@/lib/ws'
import { NewWorkspace } from './detail/NewWorkspace'
import { WorkspaceDetail, type Tab } from './detail/WorkspaceDetail'
import { WorkspaceList } from './list/WorkspaceList'
import { useWorkspace, useWorkspaceEvents, useWorkspaces, type WorkspaceDetail as Detail } from './model'

const ease = [0.23, 1, 0.32, 1] as const

/** A task's chat. The hook lives here so it only runs for a session that is open. */
function TaskChat({ row, onOpenSession }: { row: SessionRow; onOpenSession: (id: string) => void }) {
  const timeline = useSessionTimeline(row)
  const busy = timeline.live.status === 'running' || timeline.live.status === 'waiting'
  const window = useSessionContext(row, busy).data?.window
  return (
    <SessionView
      session={row}
      timeline={timeline}
      onOpenSession={onOpenSession}
      meter={window && <ContextRing window={window} provider={row.provider} />}
      contextWindow={window}
    />
  )
}

/** The row for a task's session: the listed one, or one made from the task until the session list has it. */
function chatRow(sessionId: string, sessions: SessionRow[] | undefined, ws: Detail | undefined): SessionRow | undefined {
  const listed = sessions?.find((s) => s.sessionId === sessionId)
  if (listed) return listed
  const task = ws?.items.find((i) => i.sessionId === sessionId)
  if (task) return { sessionId, provider: 'claude', summary: task.title, cwd: ws!.dir, lastModified: task.updatedAt, createdAt: task.createdAt, razh: true }
}

/**
 * Workspaces: the list (with the agent queue at its foot), the open
 * workspace's tasks, notes, agents, inbox and setup in the middle, and on the
 * right the chat of the task picked, where an agent's approval card waits.
 */
export function Workspaces({ selected, onSelect }: { selected?: string; onSelect: (id?: string) => void }) {
  useWorkspaceEvents()
  const layout = useDefaultLayout({ id: 'workspaces-layout', storage: localStorage })
  const list = useWorkspaces()
  const current = useWorkspace(selected)
  const sessions = useQuery({ queryKey: ['sessions'], queryFn: () => api<SessionRow[]>('/api/sessions') })
  const [creating, setCreating] = useState(false)
  const [tab, setTab] = useState<Tab>('tasks')
  const [openChat, setOpenChat] = useState<string>()
  const workspaces = list.data ?? []

  // A workspace picked from the list closes the new-workspace form and any chat of another workspace.
  const [shownFor, setShownFor] = useState(selected)
  if (shownFor !== selected) {
    setShownFor(selected)
    setCreating(false)
    setOpenChat(undefined)
  }

  // `/clear` inside the open chat continues in a new session; the pane follows it.
  useEffect(
    () =>
      listen((e) => {
        if (e.type === 'moved' && e.sessionId === openChat) setOpenChat(e.to)
      }),
    [openChat],
  )

  const row = openChat ? chatRow(openChat, sessions.data, current.data) : undefined
  const middle = creating ? 'new' : (current.data?.id ?? 'none')

  return (
    <ResizablePanelGroup orientation="horizontal" defaultLayout={layout.defaultLayout} onLayoutChanged={layout.onLayoutChanged}>
      <ResizablePanel id="workspaces-list" defaultSize="20" minSize={240} maxSize="34">
        <WorkspaceList
          workspaces={workspaces}
          loading={list.isPending}
          error={list.error?.message}
          selected={selected}
          creating={creating}
          onSelect={onSelect}
          onNew={() => setCreating(!creating)}
        />
      </ResizablePanel>
      <ResizableHandle />
      <ResizablePanel id="workspaces-detail" defaultSize="45" minSize={420}>
        <div className="h-full overflow-y-auto">
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={middle}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0, transition: { duration: 0.08 } }}
              transition={{ duration: 0.15, ease }}
              className="h-full"
            >
              {creating ? (
                <NewWorkspace
                  onCancel={() => setCreating(false)}
                  onCreated={(id) => {
                    setCreating(false)
                    setTab('setup')
                    onSelect(id)
                  }}
                />
              ) : current.data ? (
                <WorkspaceDetail workspace={current.data} tab={tab} onTab={setTab} openChat={openChat} onOpenChat={setOpenChat} onRemoved={() => onSelect(undefined)} />
              ) : current.isError ? (
                <p className="px-6 py-8 text-xs text-error">Could not read this workspace. {current.error.message}</p>
              ) : (
                selected === undefined && (
                  <div className="flex h-full">
                    <EmptyState icon={IconWorkspace} hue={20} title={workspaces.length ? 'No workspace picked' : 'Make your first workspace'}>
                      {workspaces.length ? 'Pick one to see its tasks, agents and inbox.' : 'Press + to group the folders of one product.'}
                    </EmptyState>
                  </div>
                )
              )}
            </motion.div>
          </AnimatePresence>
        </div>
      </ResizablePanel>
      <ResizableHandle />
      <ResizablePanel id="workspaces-chat" minSize={360}>
        {row ? (
          <TaskChat key={row.sessionId} row={row} onOpenSession={setOpenChat} />
        ) : (
          <div className="flex h-full">
            <EmptyState icon={IconChat} hue={250} title="No task chat open">
              A task an agent worked on opens its chat here: what it did, and anything it asks you to approve.
            </EmptyState>
          </div>
        )}
      </ResizablePanel>
    </ResizablePanelGroup>
  )
}
