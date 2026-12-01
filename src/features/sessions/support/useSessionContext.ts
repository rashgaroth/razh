import { useQuery } from '@tanstack/react-query'
import { api } from '@/lib/api'
import type { SessionRow } from '@/lib/types'
import type { Artifact } from './ArtifactsBox'
import type { Shell } from './ShellBox'

export type ContextWindow = { used: number; size: number; model?: string; compacted?: boolean }
export type SessionContext = { shells: Shell[]; artifacts: Artifact[]; window?: ContextWindow }

/**
 * What the server reads from the whole transcript: background shells,
 * published artifacts and how full the context window is. One query, shared
 * by the context panel and the chat header.
 */
export function useSessionContext(session: SessionRow | undefined, live: boolean) {
  return useQuery({
    queryKey: ['context', session?.sessionId],
    queryFn: () => api<SessionContext>(`/api/sessions/${session!.sessionId}/context?provider=${session!.provider}`),
    enabled: !!session,
    // Fast while a shell runs, slow while the session could change, idle otherwise.
    refetchInterval: (q) => (q.state.data?.shells.some((s) => s.status === 'running') ? 2000 : live ? 6000 : false),
  })
}
