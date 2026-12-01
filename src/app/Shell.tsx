import { useQuery } from '@tanstack/react-query'
import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useState } from 'react'
import { useDefaultLayout } from 'react-resizable-panels'
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from '@/components/ui/resizable'
import { Analytics } from '@/features/analytics/Analytics'
import { NewSession } from '@/features/new-session/NewSession'
import { getPending } from '@/features/new-session/pending'
import { SessionList } from '@/features/sessions/SessionList'
import { Settings } from '@/features/settings/Settings'
import { Tools } from '@/features/tools/Tools'
import { SessionWorkspace } from '@/features/sessions/SessionWorkspace'
import { api } from '@/lib/api'
import type { SessionRow } from '@/lib/types'
import { CommandPalette } from './CommandPalette'
import { Rail, type View } from './Rail'

/** View and selected session live in the hash so reloads and back/forward keep your place. */
function readHash(): { view: View; session?: string } {
  const [view, session] = location.hash.slice(1).split('/')
  const known: View[] = ['sessions', 'new', 'analytics', 'tools', 'settings']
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
  const current: SessionRow | undefined =
    sessions.data?.find((s) => s.sessionId === session) ??
    (pending && {
      sessionId: pending.sessionId,
      provider: pending.provider,
      summary: pending.prompt.slice(0, 80) || 'New session',
      cwd: pending.cwd,
      lastModified: pending.createdAt,
      createdAt: pending.createdAt,
    })

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setPaletteOpen((v) => !v)
      }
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
        onPick={(target) => {
          setPaletteOpen(false)
          if (target.kind === 'session') go('sessions', target.id)
          else go(target.view)
        }}
      />
    </div>
  )
}
