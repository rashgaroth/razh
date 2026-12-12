import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { usePanelRef } from 'react-resizable-panels'
import IconPanel from '~icons/solar/panel-right-bold-duotone'
import { ResizableHandle, ResizablePanel } from '@/components/ui/resizable'
import type { SessionRow } from '@/lib/types'
import { cn } from '@/lib/utils'
import { SessionView } from './chat/SessionView'
import { ContextRing } from './support/ContextRing'
import { SupportPanel } from './support/SupportPanel'
import { useTodos } from './support/todos'
import { useSessionContext } from './support/useSessionContext'
import { useSessionTimeline } from './useSessionTimeline'

let settle: ReturnType<typeof setTimeout> | undefined

/**
 * Opening or closing the column from a button glides; dragging the handle
 * stays direct, so the transition is switched on only around the toggle.
 */
function glide(change: () => void) {
  const root = document.documentElement
  root.classList.add('panels-gliding')
  // Let the class apply before the sizes change, or there is nothing to transition from.
  requestAnimationFrame(change)
  clearTimeout(settle)
  settle = setTimeout(() => root.classList.remove('panels-gliding'), 360)
}

/**
 * The chat and its context panel, side by side inside the sessions layout.
 * Both read one timeline, so they never disagree about the session.
 */
export function SessionWorkspace({ session, onOpenSession }: { session?: SessionRow; onOpenSession?: (sessionId: string) => void }) {
  const timeline = useSessionTimeline(session)
  const side = usePanelRef()
  const [sideOpen, setSideOpen] = useState(true)
  const queryClient = useQueryClient()

  // A session open in a terminal is written by another process; reload it when
  // the session list (polled every 10 s) says its transcript changed.
  const seen = useRef<{ id?: string; at?: number }>({})
  const id = session?.sessionId
  const at = session?.lastModified
  const elsewhere = session?.livePid !== undefined
  useEffect(() => {
    const prev = seen.current
    seen.current = { id, at }
    if (elsewhere && prev.id === id && prev.at !== undefined && at !== prev.at) {
      void queryClient.refetchQueries({ queryKey: ['messages', id] })
    }
  }, [id, at, elsewhere, queryClient])

  const busy = timeline.live.status === 'running' || timeline.live.status === 'waiting'
  const context = useSessionContext(session, busy || elsewhere)
  const window = context.data?.window
  // With the column hidden, the toggle carries the to-do note's dot, so open items are never out of sight.
  const todosLeft = (useTodos(id).data ?? []).filter((t) => !t.done).length
  const flagged = !sideOpen && todosLeft > 0

  const toggle = (
    <button
      type="button"
      onClick={() => glide(() => (sideOpen ? side.current?.collapse() : side.current?.expand()))}
      aria-label={sideOpen ? 'Hide context panel' : flagged ? `Show context panel, ${todosLeft} to-do${todosLeft === 1 ? '' : 's'} left` : 'Show context panel'}
      aria-pressed={sideOpen}
      className={cn(
        'pressable relative grid size-7 place-items-center rounded-md transition-colors duration-150 hover:bg-paper-2 hover:text-ink',
        sideOpen ? 'text-ink' : 'text-ink-3',
      )}
    >
      <IconPanel className="size-4" />
      {flagged && <span aria-hidden className="badge-pop absolute top-0.5 right-0.5 size-2 rounded-full bg-badge ring-2 ring-paper" />}
    </button>
  )

  return (
    <>
      <ResizablePanel id="chat" minSize={360}>
        <SessionView
          key={id ?? 'none'}
          session={session}
          timeline={timeline}
          onOpenSession={onOpenSession}
          meter={window && session && <ContextRing window={window} provider={session.provider} />}
          contextWindow={window}
          headerEnd={toggle}
        />
      </ResizablePanel>
      <ResizableHandle />
      <ResizablePanel
        id="side"
        panelRef={side}
        defaultSize="28"
        minSize={300}
        maxSize="45"
        collapsible
        collapsedSize={0}
        onResize={(size) => setSideOpen(size.inPixels > 0)}
        className="overflow-hidden"
      >
        <SupportPanel
          session={session}
          timeline={timeline}
          open={sideOpen}
          onCollapse={() => glide(() => side.current?.collapse())}
          onExpand={() => glide(() => side.current?.expand())}
        />
      </ResizablePanel>
    </>
  )
}
