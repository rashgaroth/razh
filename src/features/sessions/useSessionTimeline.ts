import { useQuery } from '@tanstack/react-query'
import { useMemo } from 'react'
import { api } from '@/lib/api'
import { mergeTimeline } from '@/lib/timeline'
import type { Block, HistoryMessage, SessionRow } from '@/lib/types'
import { useLiveSession } from './useLiveSession'

type ToolResult = Extract<Block, { type: 'tool_result' }>

/**
 * One session's messages as the chat and the support panel both see them: the
 * transcript on disk plus whatever streamed in live since it was read, and
 * every tool result by its call id.
 */
export function useSessionTimeline(session?: SessionRow) {
  const provider = session?.provider ?? 'claude'
  const live = useLiveSession(session?.sessionId, provider, session?.runStatus)

  const history = useQuery({
    queryKey: ['messages', session?.sessionId],
    queryFn: () => api<HistoryMessage[]>(`/api/sessions/${session!.sessionId}/messages?provider=${provider}`),
    enabled: !!session,
  })

  const { all, results } = useMemo(() => {
    const all = mergeTimeline(history.data ?? [], live.tail)
    const results = new Map<string, ToolResult>()
    for (const m of all) for (const b of m.content) if (b.type === 'tool_result') results.set(b.tool_use_id, b)
    return { all, results }
  }, [history.data, live.tail])

  return { provider, live, history, all, results }
}

export type Timeline = ReturnType<typeof useSessionTimeline>
