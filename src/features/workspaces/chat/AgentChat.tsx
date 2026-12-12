import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import IconAgent from '~icons/solar/cpu-bolt-bold-duotone'
import IconBack from '~icons/solar/arrow-left-linear'
import { EmptyState } from '@/components/EmptyState'
import { actionButton } from '@/components/HoldButton'
import { SessionView } from '@/features/sessions/chat/SessionView'
import { ContextRing } from '@/features/sessions/support/ContextRing'
import { useSessionContext } from '@/features/sessions/support/useSessionContext'
import { useSessionTimeline } from '@/features/sessions/useSessionTimeline'
import { api, apiError } from '@/lib/api'
import { projectName } from '@/lib/format'
import type { SessionRow } from '@/lib/types'
import { cn } from '@/lib/utils'
import { send, useCall, type Agent, type WorkspaceDetail } from '../model'

/**
 * A session's chat. The hooks live here so they only run for a session that is
 * open. It gets no `onOpenSession`, so the composer offers no Clear: a session
 * it opened would be a plain chat, not the agent's. New chat in the agent list
 * starts a fresh one; `/clear` typed here stays the agent's.
 */
function SessionChat({ row }: { row: SessionRow }) {
  const timeline = useSessionTimeline(row)
  const busy = timeline.live.status === 'running' || timeline.live.status === 'waiting'
  const window = useSessionContext(row, busy).data?.window
  return (
    <SessionView
      session={row}
      timeline={timeline}
      meter={window && <ContextRing window={window} provider={row.provider} />}
      contextWindow={window}
    />
  )
}

/**
 * The row for an agent's session: the listed one, or one made from the
 * workspace until the session list has it (a chat started a moment ago).
 */
function sessionRow(sessionId: string, sessions: SessionRow[] | undefined, ws: WorkspaceDetail, agent: Agent): SessionRow {
  const listed = sessions?.find((s) => s.sessionId === sessionId)
  if (listed) return listed
  const task = ws.items.find((i) => i.sessionId === sessionId)
  return {
    sessionId,
    provider: 'claude',
    summary: task?.title ?? `Chat with ${agent.name}`,
    cwd: ws.dir,
    lastModified: task?.updatedAt ?? Date.now(),
    createdAt: task?.createdAt ?? Date.now(),
    razh: true,
  }
}

/** The first message of a direct chat with an agent, with what the agent may do spelled out above it. */
function FirstMessage({ agent, onStarted, onConfigure }: { agent: Agent; onStarted: (sessionId: string) => void; onConfigure: () => void }) {
  const [text, setText] = useState('')
  const start = useCall((t: string) => api<{ sessionId: string }>(`/api/agents/${agent.id}/chat`, send('POST', { text: t })))
  const submit = () => text.trim() && !start.isPending && start.mutate(text.trim(), { onSuccess: (r) => onStarted(r.sessionId) })
  const reach = [
    agent.tools.length ? agent.tools.join(', ') : 'no tools',
    agent.folders.length ? `changes ${agent.folders.map((f) => projectName(f)).join(' and ')}` : 'changes nothing',
  ].join(' · ')

  if (!agent.enabled)
    return (
      <div className="flex h-full flex-col items-center justify-center gap-1">
        <EmptyState icon={IconAgent} hue={290} title={`${agent.name} is turned off`} className="flex-none">
          Turn it on in Agents to chat with it or give it tasks.
        </EmptyState>
        <button type="button" className={actionButton} onClick={onConfigure}>
          Open Agents
        </button>
      </div>
    )

  return (
    <div className="flex h-full flex-col items-center justify-center px-6 @max-md:px-4">
      <div className="w-full max-w-[64ch] space-y-4">
        <div className="space-y-1">
          <h2 className="text-lg font-semibold">Chat with {agent.name}</h2>
          <p className="text-xs text-ink-2">{agent.role || 'No role yet.'}</p>
          <p className="text-2xs text-ink-3">
            {reach}. Merging and deploying still come to you.{' '}
            <button type="button" onClick={onConfigure} className="underline underline-offset-2 hover:text-ink">
              Change
            </button>
          </p>
        </div>
        <div className="squircle rounded-lg bg-paper-2 p-1.5 ring-ink-3/0 transition-[box-shadow] duration-150 focus-within:ring-1 focus-within:ring-ink-3/40">
          <textarea
            autoFocus
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault()
                submit()
              }
            }}
            placeholder={`Ask ${agent.name} something, or give it work`}
            aria-label={`Message ${agent.name}`}
            className="field-sizing-content max-h-60 min-h-20 w-full resize-none bg-transparent px-2.5 py-2 text-sm outline-none placeholder:text-ink-3"
          />
          <div className="flex items-center gap-2 px-1">
            <span className="text-2xs text-ink-3">Enter sends, Shift+Enter for a new line</span>
            <button type="button" onClick={submit} disabled={!text.trim() || start.isPending} className={cn(actionButton, 'ml-auto h-7 bg-ink text-paper hover:bg-ink/90')}>
              {start.isPending ? 'Starting…' : 'Send'}
            </button>
          </div>
        </div>
        {start.isError && <p className="text-2xs text-error">{apiError(start.error)}</p>}
      </div>
    </div>
  )
}

/**
 * The right side of the Chat tab: the picked session (the agent's direct chat
 * or one of its task runs), or the first message of a new direct chat. On a
 * narrow pane it carries its own way back to the agent list.
 */
export function AgentChat({ ws, agent, sessionId, fresh, onBack, onStarted, onConfigure }: {
  ws: WorkspaceDetail
  agent: Agent
  /** The session to show; none means the agent's direct chat. */
  sessionId?: string
  /** Show a new direct chat even when the agent has one. */
  fresh: boolean
  onBack: () => void
  /** The direct chat began in this new session. */
  onStarted: (sessionId: string) => void
  onConfigure: () => void
}) {
  const sessions = useQuery({ queryKey: ['sessions'], queryFn: () => api<SessionRow[]>('/api/sessions') })
  const id = sessionId ?? (fresh ? undefined : agent.chatSessionId)
  return (
    <div className="flex h-full min-h-0 flex-col">
      <button
        type="button"
        onClick={onBack}
        className="pressable flex items-center gap-1.5 border-b border-hairline px-4 py-2 text-xs text-ink-3 hover:text-ink @2xl:hidden"
      >
        <IconBack className="size-3.5" />
        Agents
      </button>
      <div className="min-h-0 flex-1">
        {id ? (
          <SessionChat key={id} row={sessionRow(id, sessions.data, ws, agent)} />
        ) : (
          <FirstMessage key={agent.id} agent={agent} onStarted={onStarted} onConfigure={onConfigure} />
        )}
      </div>
    </div>
  )
}
