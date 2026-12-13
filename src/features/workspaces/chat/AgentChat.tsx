import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import IconAgent from '~icons/solar/cpu-bolt-bold-duotone'
import IconBack from '~icons/solar/arrow-left-linear'
import { EmptyState } from '@/components/EmptyState'
import { actionButton } from '@/components/HoldButton'
import { SessionView } from '@/features/sessions/chat/SessionView'
import { Composer } from '@/features/sessions/composer/Composer'
import { useDrafts } from '@/features/sessions/composer/drafts'
import { ContextRing } from '@/features/sessions/support/ContextRing'
import { useSessionContext } from '@/features/sessions/support/useSessionContext'
import type { AppMode, Attached } from '@/features/sessions/useLiveSession'
import { useSessionTimeline } from '@/features/sessions/useSessionTimeline'
import { api, apiError } from '@/lib/api'
import type { SessionRow } from '@/lib/types'
import { AgentAvatar } from '../agents/AgentAvatar'
import { send, useCall, type Agent, type WorkspaceDetail } from '../model'
import { MessengerHeader, MessengerView } from './MessengerView'

/**
 * A task run's chat, with its tools and output: the agent's direct chat reads
 * as a messenger instead (`MessengerView`). The hooks live here so they only
 * run for a session that is open. It gets no `onOpenSession`, so the composer offers no Clear: a session
 * it opened would be a plain chat, not the agent's. New chat in the agent list
 * starts a fresh one; `/clear` typed here stays the agent's.
 */
function SessionChat({ row, agent }: { row: SessionRow; agent: Agent }) {
  const timeline = useSessionTimeline(row)
  const busy = timeline.live.status === 'running' || timeline.live.status === 'waiting'
  const window = useSessionContext(row, busy).data?.window
  return (
    <SessionView
      session={row}
      timeline={timeline}
      meter={window && <ContextRing window={window} provider={row.provider} />}
      contextWindow={window}
      agent={agent.name}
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

/**
 * The first message of a direct chat with an agent, with what the agent may do
 * spelled out above it. It is the app's own composer, so files, pasted images,
 * model and effort work as in any chat; the message opens the chat on the server.
 */
function FirstMessage({
  agent,
  ws,
  onStarted,
  onConfigure,
}: {
  agent: Agent
  ws: WorkspaceDetail
  onStarted: (sessionId: string) => void
  onConfigure: () => void
}) {
  // The draft is kept per agent until the chat starts.
  const draftId = `agent-chat:${agent.id}`
  // Starts in the workspace's mode (its Settings); a pick here holds for this chat only.
  const [mode, setMode] = useState<AppMode>(ws.permissionMode)
  const start = useCall((m: { text: string; attachments: Attached[]; permissionMode: AppMode; model?: string; effort?: string }) =>
    api<{ sessionId: string }>(
      `/api/agents/${agent.id}/chat`,
      send('POST', { ...m, attachments: m.attachments.map(({ kind, name, mediaType, data }) => ({ kind, name, mediaType, data })) }),
    ),
  )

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
    <div className="@container/chat flex h-full min-h-0 flex-col">
      <MessengerHeader agent={agent} status={agent.role || 'Online'} />
      <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 px-6 text-center @max-md/chat:px-4">
        <AgentAvatar agent={agent} size="lg" />
        <div className="max-w-[52ch] space-y-1">
          <p className="text-sm font-medium">Tell {agent.name} what you need.</p>
          <p className="text-xs text-ink-2">
            {agent.name} reads the code, hands the work to the right agent and tells you how it went. Tasks it starts run{' '}
            {mode === 'bypassPermissions' ? 'in Bypass: merges and deploys go ahead without asking' : 'with merging and deploying left to you'}.{' '}
            <button type="button" onClick={onConfigure} className="underline underline-offset-2 hover:text-ink">
              The team
            </button>
          </p>
        </div>
      </div>
      <div className="shrink-0">
        {start.isError && <p className="mx-auto max-w-[80ch] px-6 text-2xs text-error">{apiError(start.error)}</p>}
        <Composer
          sessionId={draftId}
          cwd={ws.dir}
          provider="claude"
          status="idle"
          mode={mode}
          agent={agent.name}
          liveElsewhere={false}
          canCompact={false}
          autoFocus
          lastModel={agent.model}
          blocked={start.isPending ? 'Starting…' : undefined}
          onSend={(text, opts) => {
            const attachments = opts.attachments ?? []
            start.mutate(
              { text, attachments, permissionMode: mode, model: opts.model, effort: opts.effort },
              {
                onSuccess: (r) => onStarted(r.sessionId),
                // The composer cleared on send; put the message back so nothing is lost.
                onError: () => {
                  useDrafts.getState().setText(draftId, text)
                  useDrafts.getState().setAttachments(draftId, attachments)
                },
              },
            )
          }}
          onSetMode={setMode}
          onSetAfterPlan={setMode}
          onInterrupt={() => {}}
        />
      </div>
    </div>
  )
}

/**
 * The right side of the Chat tab: the picked session (the agent's direct chat
 * or one of its task runs), or the first message of a new direct chat. On a
 * narrow pane it carries its own way back to the agent list.
 */
export function AgentChat({
  ws,
  agent,
  sessionId,
  fresh,
  onBack,
  onStarted,
  onConfigure,
}: {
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
          ws.items.some((i) => i.sessionId === id) ? (
            <SessionChat key={id} row={sessionRow(id, sessions.data, ws, agent)} agent={agent} />
          ) : (
            <MessengerView key={id} row={sessionRow(id, sessions.data, ws, agent)} agent={agent} ws={ws} />
          )
        ) : (
          <FirstMessage key={agent.id} agent={agent} ws={ws} onStarted={onStarted} onConfigure={onConfigure} />
        )}
      </div>
    </div>
  )
}
