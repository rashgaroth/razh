import { useQuery } from '@tanstack/react-query'
import { addPending } from '@/features/sessions/new/pending'
import { loadPrefs, parseModel } from '@/features/sessions/new/prefs'
import { api } from '@/lib/api'

/** Example asks, shown as the empty page's placeholder in turn and as quick fills. */
export const EXAMPLES = [
  'Say good morning every day at 7am',
  'Every weekday at 9, summarize yesterday’s commits in ~/code/app',
  'Every Monday at 10, check my projects for outdated dependencies',
  'Every night at 11, tidy up my Downloads folder',
  'Every Friday at 5pm, write a short recap of my week',
]

/**
 * Starts a talk with Scheduler: a Claude session in the home folder whose
 * first message is `@Scheduler <text>`. Claude asks what it needs and confirms
 * before it saves anything (see the scheduler tools' instructions). Ask mode,
 * so the schedule's approval card shows its mode before it is saved.
 */
export function useStartAsk(onStart: (sessionId: string) => void) {
  const places = useQuery({ queryKey: ['places'], queryFn: () => api<{ home: string }>('/api/fs/places') })
  const home = places.data?.home

  function start(text: string) {
    if (!text.trim() || !home) return false
    const picked = parseModel(loadPrefs().model)
    const sessionId = crypto.randomUUID()
    addPending({
      sessionId,
      provider: 'claude',
      cwd: home,
      model: picked.provider === 'claude' ? picked.model : undefined,
      permissionMode: 'default',
      prompt: `@Scheduler ${text.trim()}`,
      createdAt: Date.now(),
    })
    onStart(sessionId)
    return true
  }

  return { ready: !!home, start }
}
