import IconAgent from '~icons/solar/cpu-bolt-bold-duotone'
import IconChat from '~icons/solar/chat-round-dots-bold-duotone'
import IconNew from '~icons/solar/pen-new-square-bold-duotone'
import { compact } from '@/lib/format'
import { cn } from '@/lib/utils'
import type { Agent, Item } from '../model'
import { TaskState } from '../tasks/TaskState'

/** Task runs listed under the picked agent; older ones stay reachable from Tasks. */
const RUNS = 8

/** What one agent is doing now, from its tasks. */
function stateOf(agent: Agent, items: Item[]) {
  const mine = items.filter((t) => t.assignee === agent.id)
  return {
    waiting: mine.filter((t) => t.status === 'waiting').length,
    running: mine.filter((t) => t.status === 'running').length,
    queued: mine.filter((t) => t.status === 'queued').length,
    runs: mine.filter((t) => t.sessionId).sort((a, b) => b.updatedAt - a.updatedAt).slice(0, RUNS),
  }
}

/**
 * The left side of the Chat tab: every agent of the workspace, what it is
 * doing, and under the picked one its direct chat and its latest task runs.
 * An agent waiting on Dwi says so in words, not only with a dot.
 */
export function AgentRail({ agents, items, agentId, sessionId, onPick, onNewChat }: {
  agents: Agent[]
  items: Item[]
  agentId?: string
  /** The open session, when it is not the agent's direct chat. */
  sessionId?: string
  onPick: (agentId: string, sessionId?: string) => void
  onNewChat: (agentId: string) => void
}) {
  return (
    <nav aria-label="Agents" className="h-full overflow-y-auto p-2">
      <ul className="space-y-0.5">
        {agents.map((a) => {
          const s = stateOf(a, items)
          const picked = a.id === agentId
          const chatOpen = picked && (!sessionId || sessionId === a.chatSessionId)
          return (
            <li key={a.id}>
              <button
                type="button"
                onClick={() => onPick(a.id)}
                aria-current={picked ? 'true' : undefined}
                className={cn(
                  'pressable flex w-full items-center gap-2.5 rounded-md px-2 py-2 text-left outline-none transition-colors duration-150',
                  picked ? 'bg-paper-2' : 'hover:bg-paper-2 focus-visible:bg-paper-2',
                )}
              >
                <span className={cn('squircle grid size-8 shrink-0 place-items-center rounded-md', picked ? 'bg-ink text-paper' : 'bg-paper-2 text-ink-2')}>
                  <IconAgent className="size-4" />
                </span>
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className={cn('truncate text-xs font-medium', !a.enabled && 'text-ink-3')}>{a.name}</span>
                  <span className="truncate text-2xs text-ink-3">
                    {!a.enabled
                      ? 'Off'
                      : s.waiting
                        ? `${s.waiting} waiting on you`
                        : s.running
                          ? `Working on ${s.running} task${s.running === 1 ? '' : 's'}`
                          : s.queued
                            ? `${s.queued} in line`
                            : a.role || 'Idle'}
                  </span>
                </span>
                {s.waiting > 0 ? (
                  <span className="size-2 shrink-0 rounded-full bg-waiting" aria-hidden />
                ) : s.running > 0 ? (
                  <span className="relative grid size-2 shrink-0 place-items-center" aria-hidden>
                    <span className="absolute inset-0 rounded-full bg-running motion-safe:animate-[breathe_2.4s_var(--ease-in-out)_infinite]" />
                    <span className="size-1.5 rounded-full bg-running" />
                  </span>
                ) : (
                  <span className="shrink-0 text-2xs text-ink-3 tabular" title="Tokens used today of its daily budget">
                    {compact(a.usedToday)}/{compact(a.dailyTokens)}
                  </span>
                )}
              </button>

              {picked && (
                <ul className="mt-0.5 mb-2 ml-[1.375rem] space-y-0.5 border-l border-hairline pl-2">
                  <li className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => onPick(a.id)}
                      aria-current={chatOpen ? 'true' : undefined}
                      className={cn(
                        'pressable flex min-w-0 flex-1 items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs outline-none',
                        chatOpen ? 'bg-ink text-paper' : 'text-ink-2 hover:bg-paper-2 focus-visible:bg-paper-2',
                      )}
                    >
                      <IconChat className="size-3.5 shrink-0" />
                      <span className="truncate">Chat</span>
                    </button>
                    {a.chatSessionId && a.enabled && (
                      <button
                        type="button"
                        onClick={() => onNewChat(a.id)}
                        aria-label={`New chat with ${a.name}`}
                        title="New chat"
                        className="squircle pressable grid size-7 shrink-0 place-items-center rounded-md text-ink-3 transition-colors duration-150 hover:bg-paper-2 hover:text-ink"
                      >
                        <IconNew className="size-3.5" />
                      </button>
                    )}
                  </li>
                  {s.runs.map((t) => {
                    const on = t.sessionId === sessionId
                    return (
                      <li key={t.id}>
                        <button
                          type="button"
                          onClick={() => onPick(a.id, t.sessionId)}
                          aria-current={on ? 'true' : undefined}
                          className={cn(
                            'pressable flex w-full flex-col gap-0.5 rounded-md px-2 py-1.5 text-left outline-none',
                            on ? 'bg-ink text-paper' : 'hover:bg-paper-2 focus-visible:bg-paper-2',
                          )}
                        >
                          <span className="truncate text-xs">{t.title}</span>
                          <TaskState status={t.status} className={cn(on && 'text-paper/70')} />
                        </button>
                      </li>
                    )
                  })}
                </ul>
              )}
            </li>
          )
        })}
      </ul>
    </nav>
  )
}
