import IconAgent from '~icons/solar/cpu-bolt-bold-duotone'
import { EmptyState } from '@/components/EmptyState'
import { actionButton } from '@/components/HoldButton'
import { cn } from '@/lib/utils'
import type { WorkspaceDetail } from '../model'
import { AgentChat } from './AgentChat'
import { AgentRail } from './AgentRail'

/** What the Chat tab shows: the agent picked, which of its sessions, and (on a narrow pane) whether the chat covers the list. */
export type ChatPick = {
  agentId?: string
  /** A task run of the agent; none means its direct chat. */
  sessionId?: string
  /** A new direct chat, even when the agent has one. */
  fresh?: boolean
  /** On a narrow pane the chat covers the agent list until Back. */
  open?: boolean
}

/** The agent the Chat tab opens on when none was picked: one waiting on Dwi, else the first. */
export function defaultAgent(ws: WorkspaceDetail) {
  const waiting = ws.items.find((t) => t.status === 'waiting' && ws.agents.some((a) => a.id === t.assignee))
  return waiting?.assignee ?? ws.agents[0]?.id
}

/**
 * The Chat tab: the workspace's agents on the left, the picked agent's chat
 * on the right. Below 42rem the two take turns: the list first, the chat over
 * it once an agent or run is picked, with Back to return.
 */
export function ChatTab({ ws, pick, onPick, onConfigure }: { ws: WorkspaceDetail; pick: ChatPick; onPick: (pick: ChatPick) => void; onConfigure: () => void }) {
  const agentId = pick.agentId && ws.agents.some((a) => a.id === pick.agentId) ? pick.agentId : defaultAgent(ws)
  const agent = ws.agents.find((a) => a.id === agentId)

  if (!agent)
    return (
      <div className="flex h-full flex-col items-center justify-center gap-1">
        <EmptyState icon={IconAgent} hue={290} title="No agents yet" className="flex-none">
          Agents chat with you here and run the workspace's tasks. Start from a preset: fullstack, code reviewer or marketing.
        </EmptyState>
        <button type="button" className={cn(actionButton, 'bg-ink text-paper hover:bg-ink/90')} onClick={onConfigure}>
          Add an agent
        </button>
      </div>
    )

  return (
    <div className="flex h-full min-h-0">
      <div className={cn('w-72 shrink-0 border-r border-hairline @max-2xl:w-full @max-2xl:border-r-0', pick.open && '@max-2xl:hidden')}>
        <AgentRail
          agents={ws.agents}
          items={ws.items}
          agentId={agent.id}
          sessionId={pick.sessionId}
          onPick={(id, sessionId) => onPick({ agentId: id, sessionId, open: true })}
          onNewChat={(id) => onPick({ agentId: id, fresh: true, open: true })}
        />
      </div>
      <div className={cn('min-w-0 flex-1', !pick.open && '@max-2xl:hidden')}>
        <AgentChat
          ws={ws}
          agent={agent}
          sessionId={pick.sessionId}
          fresh={!!pick.fresh}
          onBack={() => onPick({ ...pick, agentId: agent.id, open: false })}
          onOpenSession={(sessionId) => onPick({ agentId: agent.id, sessionId, open: true })}
          onStarted={(sessionId) => onPick({ agentId: agent.id, sessionId, open: true })}
          onConfigure={onConfigure}
        />
      </div>
    </div>
  )
}
