import { useQuery } from '@tanstack/react-query'
import { useMemo } from 'react'
import { api } from '@/lib/api'
import { mergeTimeline, resultsOf } from './timeline'
import type { HistoryMessage, SessionRow } from '@/lib/types'
import { useLiveSession } from './useLiveSession'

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
    return { all, results: resultsOf(all) }
  }, [history.data, live.tail])

  return { provider, live, history, all, results }
}

export type Timeline = ReturnType<typeof useSessionTimeline>
