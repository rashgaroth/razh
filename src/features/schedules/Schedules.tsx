import { useQuery } from '@tanstack/react-query'
import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useState, type ReactNode } from 'react'
import { useDefaultLayout } from 'react-resizable-panels'
import IconAlarm from '~icons/solar/alarm-bold-duotone'
import IconHistory from '~icons/solar/history-bold-duotone'
import { EmptyState } from '@/components/EmptyState'
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from '@/components/ui/resizable'
import { Sheet, SheetContent } from '@/components/ui/sheet'
import { SessionView } from '@/features/sessions/chat/SessionView'
import { markRead } from '@/features/sessions/list/unread'
import { getPending, pendingRow } from '@/features/sessions/new/pending'
import { ContextRing } from '@/features/sessions/support/ContextRing'
import { useSessionContext } from '@/features/sessions/support/useSessionContext'
import { useSessionTimeline } from '@/features/sessions/useSessionTimeline'
import { useInView } from '@/hooks/useInView'
import { api } from '@/lib/api'
import type { SessionRow } from '@/lib/types'
import { listen } from '@/lib/ws'
import { AskHero } from './ask/AskHero'
import { ScheduleSettings } from './detail/ScheduleSettings'
import { ScheduleList } from './list/ScheduleList'
import { useSchedules, type Schedule } from './model'
import { ScheduleActions } from './run/ScheduleActions'
import { ScheduleHeading } from './run/ScheduleHeading'

const ease = [0.23, 1, 0.32, 1] as const

/** A run's chat. The hook lives here so it only runs for a session that is open. */
function RunChat({ row, heading, headerEnd, onOpenSession }: { row: SessionRow; heading?: ReactNode; headerEnd?: ReactNode; onOpenSession: (id: string) => void }) {
  const timeline = useSessionTimeline(row)
  const busy = timeline.live.status === 'running' || timeline.live.status === 'waiting'
  const window = useSessionContext(row, busy).data?.window
  return (
    <SessionView
      session={row}
      timeline={timeline}
      onOpenSession={onOpenSession}
      heading={heading}
      headerEnd={headerEnd}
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

/** A schedule with no run to show yet: the same header a run's chat has, over a line on what comes next. */
function NoRun({ heading, headerEnd }: { heading: ReactNode; headerEnd: ReactNode }) {
  return (
    <div className="flex h-full flex-col">
      <header className="flex h-16 shrink-0 items-center gap-3 border-b border-hairline px-6">
        {heading}
        {headerEnd}
      </header>
      <div className="flex flex-1">
        <EmptyState icon={IconHistory} hue={140} title="No runs yet">
          Its first run opens here as a chat. Run now to try it.
        </EmptyState>
      </div>
    </div>
  )
}

/**
 * Schedules: prompts Claude runs on a cron, each run a chat. The list picks a
 * schedule; the rest of the page is its run's chat, headed by when the
 * schedule runs, which run is open, Run now and a settings button. Settings
 * slide in from the left, over the list. With nothing scheduled the page is
 * one centered field, then the talk with Scheduler it starts.
 */
export function Schedules({ selected, onSelect }: { selected?: string; onSelect: (id?: string) => void }) {
  const layout = useDefaultLayout({ id: 'schedules-chat-layout', storage: localStorage })
  const schedules = useSchedules()
  const sessions = useQuery({ queryKey: ['sessions'], queryFn: () => api<SessionRow[]>('/api/sessions') })
  const list = schedules.data ?? []
  const current = list.find((s) => s.id === selected)
  const [openRun, setOpenRun] = useState<string>()
  // New schedule opens the Ask field in the chat pane; opening any run or talk closes it.
  const [asking, setAsking] = useState(false)
  const [settings, setSettings] = useState(false)
  // The page is the sheet's frame: it slides in from the page's left edge, not the window's.
  const [page, setPage] = useState<HTMLDivElement | null>(null)
  const openChat = (sessionId: string) => {
    setAsking(false)
    setOpenRun(sessionId)
  }

  // Picking a schedule opens its latest run; one with no runs yet leaves the open chat (often the Ask that made it).
  const [openedFor, setOpenedFor] = useState(selected)
  if (openedFor !== selected) {
    setOpenedFor(selected)
    setSettings(false)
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

  // A run's result is read once its chat is open on screen after it ended; one that ends while open is read as it lands.
  const inView = useInView()
  const openEnded = openRun ? list.flatMap((s) => s.runs).find((r) => r.sessionId === openRun)?.endedAt : undefined
  useEffect(() => {
    if (openRun && openEnded !== undefined && inView) markRead(openRun, openEnded)
  }, [openRun, openEnded, inView])

  if (schedules.isSuccess && list.length === 0)
    return row ? <RunChat key={row.sessionId} row={row} onOpenSession={setOpenRun} /> : <AskHero onStart={setOpenRun} />

  const heading = current && <ScheduleHeading schedule={current} />
  const actions = current && <ScheduleActions schedule={current} openRun={openRun} onOpenRun={openChat} onSettings={() => setSettings(true)} />

  function chat() {
    if (asking) return <AskHero onStart={openChat} onCancel={() => setAsking(false)} />
    if (row) return <RunChat key={row.sessionId} row={row} heading={heading} headerEnd={actions} onOpenSession={openChat} />
    if (current) return <NoRun heading={heading} headerEnd={actions} />
    return (
      <div className="flex h-full">
        <EmptyState icon={IconAlarm} hue={140} title="No schedule picked">
          Pick one to read its runs and keep talking about them.
        </EmptyState>
      </div>
    )
  }

  return (
    <div ref={setPage} className="relative h-full overflow-hidden">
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
        <ResizablePanel id="schedules-chat" minSize={420}>
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={asking ? 'ask' : (current?.id ?? 'none')}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0, transition: { duration: 0.08 } }}
              transition={{ duration: 0.15, ease }}
              className="h-full"
            >
              {chat()}
            </motion.div>
          </AnimatePresence>
        </ResizablePanel>
      </ResizablePanelGroup>

      {current && (
        <Sheet open={settings} onOpenChange={setSettings}>
          <SheetContent container={page}>
            <ScheduleSettings
              schedule={current}
              onRemoved={() => {
                setSettings(false)
                onSelect(undefined)
              }}
            />
          </SheetContent>
        </Sheet>
      )}
    </div>
  )
}
