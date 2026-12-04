import { useQuery } from '@tanstack/react-query'
import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useState } from 'react'
import { useDefaultLayout } from 'react-resizable-panels'
import IconAlarm from '~icons/solar/alarm-bold-duotone'
import IconChat from '~icons/solar/chat-round-dots-bold-duotone'
import { EmptyState } from '@/components/EmptyState'
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from '@/components/ui/resizable'
import { SessionView } from '@/features/sessions/chat/SessionView'
import { getPending, pendingRow } from '@/features/sessions/new/pending'
import { ContextRing } from '@/features/sessions/support/ContextRing'
import { useSessionContext } from '@/features/sessions/support/useSessionContext'
import { useSessionTimeline } from '@/features/sessions/useSessionTimeline'
import { api } from '@/lib/api'
import type { SessionRow } from '@/lib/types'
import { listen } from '@/lib/ws'
import { AskHero } from './ask/AskHero'
import { ScheduleDetail } from './detail/ScheduleDetail'
import { useSchedules, type Schedule } from './model'
import { ScheduleList } from './list/ScheduleList'

const ease = [0.23, 1, 0.32, 1] as const

/** A run's chat. The hook lives here so it only runs for a session that is open. */
function RunChat({ row, onOpenSession }: { row: SessionRow; onOpenSession: (id: string) => void }) {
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

/** The row for a run's session: the listed one, the pending one, or one made from the schedule until the list has it. */
function runRow(sessionId: string, sessions: SessionRow[] | undefined, schedules: Schedule[]): SessionRow | undefined {
  const listed = sessions?.find((s) => s.sessionId === sessionId)
  if (listed) return listed
  const pending = getPending(sessionId)
  if (pending) return pendingRow(pending)
  for (const s of schedules) {
    const run = s.runs.find((r) => r.sessionId === sessionId)
    if (run) return { sessionId, provider: 'claude', summary: s.name, cwd: s.cwd, lastModified: run.firedAt, createdAt: run.firedAt, razh: true }
  }
}

/**
 * Schedules: prompts Claude runs on a cron, each run a new session. The list
 * picks a schedule, the middle pane edits it and lists its runs, and the
 * right pane is a run's chat, so a result can be talked about right there.
 * With nothing scheduled the page is one centered field, then the talk with
 * Scheduler it starts, until the first schedule exists.
 */
export function Schedules({ selected, onSelect }: { selected?: string; onSelect: (id?: string) => void }) {
  const layout = useDefaultLayout({ id: 'schedules-layout', storage: localStorage })
  const schedules = useSchedules()
  const sessions = useQuery({ queryKey: ['sessions'], queryFn: () => api<SessionRow[]>('/api/sessions') })
  const list = schedules.data ?? []
  const current = list.find((s) => s.id === selected)
  const [openRun, setOpenRun] = useState<string>()
  // New schedule opens the Ask field in the chat pane; opening any run or talk closes it.
  const [asking, setAsking] = useState(false)
  const openChat = (sessionId: string) => {
    setAsking(false)
    setOpenRun(sessionId)
  }

  // Picking a schedule opens its latest run; one with no runs yet leaves the open chat (often the Ask that made it).
  const [openedFor, setOpenedFor] = useState(selected)
  if (openedFor !== selected) {
    setOpenedFor(selected)
    const latest = current?.runs.find((r) => r.sessionId)?.sessionId
    if (latest) {
      setAsking(false)
      setOpenRun(latest)
    }
  }

  // `/clear` inside the open run continues in a new session; the pane follows it.
  useEffect(
    () =>
      listen((e) => {
        if (e.type === 'moved' && e.sessionId === openRun) setOpenRun(e.to)
      }),
    [openRun],
  )

  // A schedule saved from the open talk is picked at once, so the page lands on what was just made.
  const made = openRun && !current ? list.find((s) => s.createdFrom === openRun) : undefined
  useEffect(() => {
    if (made) onSelect(made.id)
  }, [made, onSelect])

  const row = openRun ? runRow(openRun, sessions.data, list) : undefined

  if (schedules.isSuccess && list.length === 0)
    return row ? <RunChat key={row.sessionId} row={row} onOpenSession={setOpenRun} /> : <AskHero onStart={setOpenRun} />

  return (
    <ResizablePanelGroup orientation="horizontal" defaultLayout={layout.defaultLayout} onLayoutChanged={layout.onLayoutChanged}>
      <ResizablePanel id="schedules-list" defaultSize="24" minSize={260} maxSize="40">
        <ScheduleList
          schedules={list}
          loading={schedules.isPending}
          error={schedules.error?.message}
          selected={selected}
          onSelect={onSelect}
          asking={asking}
          onNew={() => setAsking(!asking)}
        />
      </ResizablePanel>
      <ResizableHandle />
      <ResizablePanel id="schedules-detail" defaultSize="36" minSize={340}>
        <div className="h-full overflow-y-auto">
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={current?.id ?? 'none'}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0, transition: { duration: 0.08 } }}
              transition={{ duration: 0.15, ease }}
              className="h-full"
            >
              {current ? (
                <ScheduleDetail schedule={current} openRun={openRun} onOpenRun={openChat} onRemoved={() => onSelect(undefined)} />
              ) : (
                <div className="flex h-full">
                  <EmptyState icon={IconAlarm} hue={140} title={list.length ? 'No schedule picked' : 'No schedules yet'}>
                    {list.length ? 'Pick one to see when it runs and what it did.' : 'Schedules you make show here.'}
                  </EmptyState>
                </div>
              )}
            </motion.div>
          </AnimatePresence>
        </div>
      </ResizablePanel>
      <ResizableHandle />
      <ResizablePanel id="schedules-chat" minSize={380}>
        {asking ? (
          <AskHero onStart={openChat} onCancel={() => setAsking(false)} />
        ) : row ? (
          <RunChat key={row.sessionId} row={row} onOpenSession={openChat} />
        ) : (
          <div className="flex h-full">
            <EmptyState icon={IconChat} hue={250} title="No run open">
              Pick a run to read its result and keep talking to Claude about it.
            </EmptyState>
          </div>
        )}
      </ResizablePanel>
    </ResizablePanelGroup>
  )
}
