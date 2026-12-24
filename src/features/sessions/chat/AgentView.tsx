import { useQuery } from '@tanstack/react-query'
import { useEffect, useMemo, useRef } from 'react'
import { RUN_STATE } from '@/components/runState'
import { api } from '@/lib/api'
import { compact } from '@/lib/format'
import type { HistoryMessage } from '@/lib/types'
import { cn } from '@/lib/utils'
import type { SubAgent } from '@/lib/ws'
import { SessionCwd } from '../media/shared'
import { resultsOf } from '../timeline'
import { Message } from './Message'
import { visibleMessages } from './visible'
import { Working } from './Working'

/** Seconds as "42s" or "3m 5s". */
function took(ms: number) {
  const s = Math.max(1, Math.round(ms / 1000))
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${s % 60}s`
}

/**
 * One agent's tab: what it was asked and is doing now, over its own
 * conversation, read from its transcript and read again every 2 s while it
 * runs. Drawn with the chat's own messages; it follows new output while the
 * end is in view.
 */
export function AgentView({ sessionId, cwd, agent }: { sessionId: string; cwd?: string; agent: SubAgent }) {
  const running = agent.status === 'running'
  const transcript = useQuery({
    queryKey: ['agent-messages', sessionId, agent.id],
    queryFn: () => api<HistoryMessage[]>(`/api/sessions/${sessionId}/agents/${agent.id}/messages`),
    refetchInterval: running ? 2000 : false,
    // Its transcript appears a moment after it starts; until then the 404 just means "not yet".
    retry: running,
  })
  // One last read once it settles, so its final reply shows.
  const { refetch } = transcript
  useEffect(() => {
    if (!running) void refetch()
  }, [running, refetch])

  const rows = useMemo(() => visibleMessages(transcript.data ?? []), [transcript.data])
  const results = useMemo(() => resultsOf(transcript.data ?? []), [transcript.data])

  const scrollRef = useRef<HTMLDivElement>(null)
  const stick = useRef(true)
  useEffect(() => {
    const el = scrollRef.current
    if (el && stick.current) el.scrollTop = el.scrollHeight
  }, [rows.length])

  const now = agent.activity ?? agent.lastTool
  const stats = [
    agent.toolUses ? `${agent.toolUses} ${agent.toolUses === 1 ? 'tool' : 'tools'}` : undefined,
    agent.tokens ? `${compact(agent.tokens)} tokens` : undefined,
    agent.endedAt ? `took ${took(agent.endedAt - agent.startedAt)}` : undefined,
  ].filter(Boolean)

  return (
    <div role="tabpanel" aria-label={agent.description} className="absolute inset-0 z-30 flex flex-col bg-paper">
      <div className="border-b border-hairline px-6 py-3">
        <div className="mx-auto w-full max-w-[80ch]">
          <p className="flex min-w-0 items-baseline gap-2">
            <span className="truncate text-sm font-semibold">{agent.description}</span>
            {agent.type && <span className="shrink-0 rounded-md bg-paper-2 px-1.5 py-0.5 text-2xs text-ink-2">{agent.type}</span>}
            <span className="ml-auto flex shrink-0 items-center gap-1.5 text-2xs text-ink-3">
              <span className={cn('size-1.5 rounded-full', RUN_STATE[agent.status].dot)} aria-hidden />
              {RUN_STATE[agent.status].label}
            </span>
          </p>
          {(running ? (agent.summary ?? now) : agent.summary) && (
            <p className={cn('mt-1 text-xs text-ink-2', !running && 'line-clamp-2')}>{running ? (agent.summary ?? now) : agent.summary}</p>
          )}
          {stats.length > 0 && <p className="mt-0.5 text-2xs text-ink-3 tabular">{stats.join(' · ')}</p>}
        </div>
      </div>
      <div
        ref={scrollRef}
        className="min-h-0 flex-1 overflow-y-auto py-3"
        onScroll={(e) => {
          const el = e.currentTarget
          stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80
        }}
      >
        <div className="mx-auto w-full max-w-[calc(80ch+3rem)]">
          {transcript.isPending && <p className="px-6 py-4 text-xs text-ink-3">Reading its transcript…</p>}
          {transcript.isError && !running && <p className="px-6 py-4 text-xs text-ink-3">This agent left no transcript.</p>}
          <SessionCwd value={cwd}>
            {rows.map((m) => (
              <Message key={m.uuid} message={m} results={results} />
            ))}
          </SessionCwd>
          {running && <Working provider="claude" phase={{ kind: now ? 'tool' : 'thinking', tool: agent.lastTool }} since={agent.startedAt} />}
        </div>
      </div>
    </div>
  )
}
