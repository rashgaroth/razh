import { useQuery } from '@tanstack/react-query'
import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useDefaultLayout } from 'react-resizable-panels'
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from '@/components/ui/resizable'
import { Analytics } from '@/features/analytics/Analytics'
import { Schedules } from '@/features/schedules/Schedules'
import { NewSession } from '@/features/sessions/new/NewSession'
import { getPending, pendingRow } from '@/features/sessions/new/pending'
import { SessionList } from '@/features/sessions/list/SessionList'
import { Settings } from '@/features/settings/Settings'
import { Tools } from '@/features/tools/Tools'
import { Workspaces } from '@/features/workspaces/Workspaces'
import { SessionWorkspace } from '@/features/sessions/SessionWorkspace'
import { api } from '@/lib/api'
import { runCommand } from '@/lib/commands'
import type { SessionRow } from '@/lib/types'
import { CommandPalette } from './CommandPalette'
import { hotkeyFor, type HotkeyId } from './hotkeys'
import { Rail, type View } from './Rail'
import { useFocusTime } from './useFocusTime'

/** View and selected session live in the hash so reloads and back/forward keep your place. */
function readHash(): { view: View; session?: string } {
  const [view, session] = location.hash.slice(1).split('/')
  const known: View[] = ['sessions', 'new', 'workspaces', 'schedules', 'analytics', 'tools', 'settings']
  return { view: known.includes(view as View) ? (view as View) : 'sessions', session: session || undefined }
}

function useHashState() {
  const [state, setState] = useState(readHash)
  useEffect(() => {
    const onHash = () => setState(readHash())
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])
  const go = (view: View, session?: string) => {
    location.hash = session ? `${view}/${session}` : view
  }
  return { ...state, go }
}

export function Shell() {
  const { view, session, go } = useHashState()
  const [paletteOpen, setPaletteOpen] = useState(false)
  const layout = useDefaultLayout({ id: 'sessions-layout', storage: localStorage })
  const sessions = useQuery({ queryKey: ['sessions'], queryFn: () => api<SessionRow[]>('/api/sessions') })
  const pending = getPending(session)
  const current: SessionRow | undefined = sessions.data?.find((s) => s.sessionId === session) ?? (pending && pendingRow(pending))
  // Focus time goes to the session on screen: the Sessions chat or a schedule's run.
  useFocusTime(
    (view === 'sessions' || view === 'schedules') && session ? { sessionId: session, provider: current?.provider ?? 'claude' } : null,
    sessions.data,
  )

  // The session last open on the Sessions page, so a shortcut from another page returns to it.
  const lastSession = useRef<string>(undefined)
  useEffect(() => {
    if (view === 'sessions') lastSession.current = session
  }, [view, session])
  const toSessions = () => view !== 'sessions' && go('sessions', lastSession.current)

  /** Carries out a shortcut; returns false when it does not apply here and the browser keeps the key. */
  function runHotkey(id: HotkeyId) {
    switch (id) {
      case 'palette':
        setPaletteOpen((v) => !v)
        return true
      case 'schedules':
        go('schedules')
        return true
      case 'search-sessions':
        toSessions()
        runCommand('search-sessions')
        return true
      case 'git':
      case 'session-panel':
      case 'terminal-panel':
        toSessions()
        runCommand(id === 'git' ? 'context-git' : id === 'terminal-panel' ? 'context-terminal' : 'context-session')
        return true
      case 'find':
        // Only a chat has something to find; elsewhere the browser's own find stays.
        if (view !== 'sessions' || !current) return false
        runCommand('find-in-session')
        return true
    }
  }
  const hotkeys = useRef(runHotkey)
  useLayoutEffect(() => {
    hotkeys.current = runHotkey
  })

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Inside the Terminal tab's shell, Ctrl belongs to the shell (Ctrl+K, Ctrl+F, ...); ⌘ still reaches the app.
      if (e.ctrlKey && !e.metaKey && e.target instanceof Element && e.target.closest('.xterm')) return
      const id = hotkeyFor(e)
      if (id && hotkeys.current(id)) e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  return (
    <div className="flex h-full bg-paper-2">
      <Rail view={view} onSelect={(v) => go(v, v === 'sessions' ? session : undefined)} />

      <main className="squircle plan-frame relative my-2 mr-2 min-w-0 flex-1 overflow-hidden rounded-xl bg-paper">
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={view}
            initial={{ opacity: 0, transform: 'translateY(4px)' }}
            animate={{ opacity: 1, transform: 'translateY(0px)' }}
            exit={{ opacity: 0, transition: { duration: 0.08 } }}
            transition={{ duration: 0.2, ease: [0.23, 1, 0.32, 1] }}
            className="h-full"
          >
            {view === 'sessions' && (
              <ResizablePanelGroup
                orientation="horizontal"
                defaultLayout={layout.defaultLayout}
                onLayoutChanged={layout.onLayoutChanged}
              >
                <ResizablePanel id="list" defaultSize="22" minSize={220} maxSize="45" collapsible collapsedSize={0}>
                  <SessionList selected={session} onSelect={(id) => go('sessions', id)} />
                </ResizablePanel>
                <ResizableHandle />
                <SessionWorkspace session={current} onOpenSession={(id) => go('sessions', id)} />
              </ResizablePanelGroup>
            )}
            {view === 'new' && <NewSession onStart={(id) => go('sessions', id)} />}
            {view === 'workspaces' && <Workspaces selected={session} onSelect={(id) => go('workspaces', id)} />}
            {view === 'schedules' && <Schedules selected={session} onSelect={(id) => go('schedules', id)} />}
            {view === 'analytics' && <Analytics onOpenSession={(id) => go('sessions', id)} />}
            {view === 'tools' && <Tools />}
            {view === 'settings' && <Settings />}
          </motion.div>
        </AnimatePresence>
      </main>

      <CommandPalette
        open={paletteOpen}
        onOpenChange={setPaletteOpen}
        sessions={sessions.data ?? []}
        canFind={view === 'sessions' && !!current}
        onPick={(target) => {
          setPaletteOpen(false)
          if (target.kind === 'session') go('sessions', target.id)
          else if (target.kind === 'hotkey') runHotkey(target.id)
          else go(target.view)
        }}
      />
    </div>
  )
}
