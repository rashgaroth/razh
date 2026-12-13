import { useQueryClient } from '@tanstack/react-query'
import { api } from '@/lib/api'
import type { SessionRow } from '@/lib/types'
import { Composer } from '../composer/Composer'
import { addPending, getPending, takeNewSession } from '../new/pending'
import type { Timeline } from '../useSessionTimeline'

/** The mode a fresh session keeps from this one: plan mode's return mode while planning, else the mode itself. */
function carriedMode(mode: string | undefined, afterPlan: string | undefined) {
  const m = mode === 'plan' ? (afterPlan ?? 'default') : (mode ?? 'default')
  return m === 'acceptEdits' || m === 'bypassPermissions' ? m : 'default'
}

/**
 * The composer of an open session, wired to its run: sending (a session opened
 * by Clear is created by its first message), the permission mode, plan mode's
 * return mode, Clear, Reset and Stop. Every view of a session uses this one.
 */
export function SessionComposer({
  session,
  timeline,
  liveElsewhere,
  canCompact,
  lastModel,
  agent,
  onOpenSession,
  onSend,
}: {
  session: SessionRow
  timeline: Timeline
  liveElsewhere: boolean
  canCompact: boolean
  lastModel?: string
  /** The workspace agent this session belongs to, by name. */
  agent?: string
  /** Offers Clear, opening the fresh session it makes. */
  onOpenSession?: (sessionId: string) => void
  /** Hears each message just before it goes out (the views stick to the bottom then). */
  onSend?: () => void
}) {
  const queryClient = useQueryClient()
  const { provider, live } = timeline
  return (
    <Composer
      key={session.sessionId}
      sessionId={session.sessionId}
      cwd={session.cwd}
      provider={provider}
      status={live.status}
      // A fresh session shows the mode it will start in until the server reports one.
      mode={live.mode ?? getPending(session.sessionId)?.permissionMode}
      liveElsewhere={liveElsewhere}
      canCompact={canCompact}
      agent={agent}
      onSend={(text, opts) => {
        onSend?.()
        // A session opened by Clear is created by its first message.
        const p = takeNewSession(session.sessionId)
        // Starts in the session's mode; a typed `/plan` rides on the message (`opts`), so approving the plan returns to that mode.
        const newSession = p && { cwd: p.cwd, model: p.model, effort: p.effort, permissionMode: p.permissionMode }
        live.send(text, { ...opts, newSession })
      }}
      onSetMode={live.setMode}
      afterPlan={live.afterPlan}
      onSetAfterPlan={live.setAfterPlan}
      onClear={
        onOpenSession && session.cwd
          ? (pick) => {
              const sessionId = crypto.randomUUID()
              // The fresh session keeps this one's permission mode (the one plan mode returns to, if planning), model and effort.
              const permissionMode = carriedMode(live.mode, live.afterPlan)
              addPending({ sessionId, provider: 'claude', cwd: session.cwd!, permissionMode, ...pick, prompt: '', createdAt: Date.now() })
              onOpenSession(sessionId)
            }
          : undefined
      }
      onReset={
        provider === 'claude'
          ? async (pick) => {
              const id = session.sessionId
              try {
                const { cwd } = await api<{ cwd?: string }>('/api/sessions/reset', {
                  method: 'POST',
                  headers: { 'content-type': 'application/json' },
                  body: JSON.stringify({ sessionId: id }),
                })
                // Same id, nothing in it: the next message starts a fresh transcript here, in the same mode, model and effort.
                const permissionMode = carriedMode(live.mode, live.afterPlan)
                addPending({ sessionId: id, provider: 'claude', cwd: cwd ?? session.cwd ?? '', permissionMode, ...pick, prompt: '', createdAt: Date.now() })
                live.reset()
                queryClient.setQueryData(['messages', id], [])
                queryClient.removeQueries({ queryKey: ['context', id] })
                void queryClient.invalidateQueries({ queryKey: ['sessions'] })
                return undefined
              } catch (err) {
                return err instanceof Error ? err.message.replace(/^\d{3}\s+/, '').replace(/^\{"error":"(.*)"\}$/, '$1') : 'Could not reset this session.'
              }
            }
          : undefined
      }
      onInterrupt={live.interrupt}
      autoFocus
      lastModel={lastModel}
    />
  )
}
