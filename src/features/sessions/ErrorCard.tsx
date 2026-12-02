import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import IconVisit from '~icons/solar/arrow-right-up-bold-duotone'
import IconSignedIn from '~icons/solar/check-circle-bold-duotone'
import IconApi from '~icons/solar/danger-triangle-bold-duotone'
import IconAuth from '~icons/solar/key-minimalistic-bold-duotone'
import IconLogin from '~icons/solar/login-3-bold-duotone'
import IconRetry from '~icons/solar/restart-bold-duotone'
import IconOffline from '~icons/solar/wi-fi-off-bold-duotone'
import IconUnreachable from '~icons/solar/cloud-x-bold-duotone'
import { agentError, CONTINUE, type AgentError } from '@/lib/agentError'
import { api } from '@/lib/api'
import type { Provider } from '@/lib/types'
import { cn } from '@/lib/utils'

const ease = [0.23, 1, 0.32, 1] as const

type LoginState = { state: 'idle' | 'pending' | 'done' | 'failed'; url?: string; message?: string }

const AGENT: Record<Provider, string> = { claude: 'Claude', codex: 'Codex' }
const CLI: Record<Provider, string> = { claude: 'Claude Code', codex: 'Codex' }

const primary =
  'pressable inline-flex h-7 shrink-0 items-center gap-1.5 rounded-md bg-ink px-3 whitespace-nowrap text-2xs font-medium text-paper disabled:pointer-events-none disabled:opacity-50'
const quiet =
  'pressable inline-flex h-7 shrink-0 items-center gap-1.5 rounded-md px-2.5 whitespace-nowrap text-2xs font-medium text-ink-3 transition-colors duration-150 hover:bg-paper-2 hover:text-ink'

function subscribeOnline(l: () => void) {
  window.addEventListener('online', l)
  window.addEventListener('offline', l)
  return () => {
    window.removeEventListener('online', l)
    window.removeEventListener('offline', l)
  }
}

/** Whether this Mac has a network connection, as the browser sees it. */
function useOnline() {
  return useSyncExternalStore(subscribeOnline, () => navigator.onLine)
}

function titleOf(e: AgentError, agent: string, online: boolean) {
  if (e.kind === 'auth') return `${agent} is signed out`
  if (e.kind === 'network') return online ? `Couldn't reach ${agent}` : "You're offline"
  if (e.status === 429 || /rate.?limit/i.test(e.detail)) return `${agent} hit a rate limit`
  if (e.status === 529 || /overloaded/i.test(e.detail)) return `${agent} is overloaded`
  if (e.status && e.status >= 500) return `${agent}'s API had a problem`
  return `${agent} stopped`
}

/** Content that swaps in place with a short blur crossfade, keyed by what it says. */
function Swap({ id, children, className }: { id: string; children: ReactNode; className?: string }) {
  return (
    <AnimatePresence mode="popLayout" initial={false}>
      <motion.span
        key={id}
        initial={{ opacity: 0, filter: 'blur(2px)', transform: 'scale(0.9)' }}
        animate={{ opacity: 1, filter: 'blur(0px)', transform: 'scale(1)' }}
        exit={{ opacity: 0, filter: 'blur(2px)', transform: 'scale(0.9)', transition: { duration: 0.1 } }}
        transition={{ duration: 0.18, ease }}
        className={className}
      >
        {children}
      </motion.span>
    </AnimatePresence>
  )
}

/**
 * The last turn's failure, inline at the end of the conversation: what went
 * wrong in plain words and the one action that fixes it. Signed out offers
 * Log in (through the agent's own CLI, in the browser), then Retry; a lost
 * connection or an API error offers Retry.
 */
export function ErrorCard({
  text,
  code,
  provider,
  prompt,
  disabled,
  onRetry,
}: {
  text: string
  /** Codex's error code, when it gave one. */
  code?: string
  provider: Provider
  /** What Retry sends: the failed prompt again, or a nudge to continue. */
  prompt: string
  /** A turn is running or a terminal holds the session, so nothing can be sent. */
  disabled?: boolean
  onRetry: () => void
}) {
  const agent = AGENT[provider]
  const error = agentError(text, code)
  const online = useOnline()
  const queryClient = useQueryClient()
  const retryRef = useRef<HTMLButtonElement>(null)

  // Only a sign-in started from this card counts; an older one may have finished long ago.
  const [started, setStarted] = useState(false)
  const login = useQuery({
    queryKey: ['login', provider],
    queryFn: () => api<LoginState>(`/api/login?provider=${provider}`),
    enabled: started,
    refetchInterval: (q) => (q.state.data?.state === 'pending' ? 1000 : false),
  })
  const start = useMutation({
    mutationFn: () => api<LoginState>('/api/login', { method: 'POST', body: JSON.stringify({ provider }) }),
    onSuccess: (data) => {
      queryClient.setQueryData(['login', provider], data)
      setStarted(true)
    },
  })
  const sign: LoginState['state'] = start.isPending ? 'pending' : started ? (login.data?.state ?? 'pending') : 'idle'
  const signedIn = error.kind === 'auth' && sign === 'done'
  const canRetry = error.kind !== 'auth' || signedIn

  // Signing in is the slow part; once it is done, Retry is the next thing to press.
  useEffect(() => {
    if (signedIn) retryRef.current?.focus({ preventScroll: true })
  }, [signedIn])

  function cancel() {
    setStarted(false)
    queryClient.removeQueries({ queryKey: ['login', provider] })
    void api('/api/login', { method: 'DELETE', body: JSON.stringify({ provider }) }).catch(() => undefined)
  }

  const offline = error.kind === 'network' && !online
  const title = signedIn ? `Signed in to ${agent}` : titleOf(error, agent, online)
  const detail = signedIn
    ? 'Retry to pick up where it stopped.'
    : offline
      ? `${agent} needs the internet. Retry once you're back online.`
      : // A bare "Overloaded" only repeats the title; say what to do instead.
        error.detail.length < 24 && (error.status === 529 || /overloaded/i.test(error.detail))
        ? `Anthropic's servers are busy right now. Retry in a moment.`
        : error.detail
  const failed = sign === 'failed' ? (login.data?.message ?? 'Sign-in did not finish.') : start.isError ? start.error.message : undefined

  const [iconKey, Icon] = signedIn
    ? ['signed-in', IconSignedIn]
    : error.kind === 'auth'
      ? ['auth', IconAuth]
      : offline
        ? ['offline', IconOffline]
        : error.kind === 'network'
          ? ['unreachable', IconUnreachable]
          : ['api', IconApi]
  const hint = canRetry
    ? prompt === CONTINUE
      ? `Asks ${agent} to continue`
      : `Sends “${prompt.replace(/\s+/g, ' ')}” again`
    : sign === 'pending'
      ? undefined
      : `Opens your browser to sign in to ${CLI[provider]}.`

  return (
    <motion.div
      layout="position"
      initial={{ opacity: 0, transform: 'translateY(6px) scale(0.98)' }}
      animate={{ opacity: 1, transform: 'translateY(0px) scale(1)' }}
      exit={{ opacity: 0, transform: 'scale(0.98)', transition: { duration: 0.12 } }}
      transition={{ duration: 0.22, ease }}
      style={{ transformOrigin: 'bottom center' }}
      role="alert"
      className={cn(
        'squircle rounded-lg border bg-paper p-3 transition-[border-color] duration-200 ease-out',
        signedIn ? 'border-running/40' : 'border-error/35',
      )}
    >
      <div className="flex items-start gap-2">
        <Swap id={iconKey} className="mt-0.5 grid shrink-0">
          <Icon className={cn('size-4', signedIn ? 'text-running' : 'text-error')} aria-hidden />
        </Swap>
        <div className="min-w-0 flex-1">
          <p className="text-xs font-medium">
            <Swap id={title}>{title}</Swap>
          </p>
          <p className="mt-0.5 max-w-[72ch] text-2xs break-words text-ink-2">{detail}</p>
          {failed && <p className="mt-1 max-w-[72ch] text-2xs break-words text-error">{failed}</p>}
        </div>
      </div>

      <div className="mt-3 flex min-w-0 items-center gap-1.5">
        {canRetry ? (
          <button ref={retryRef} type="button" disabled={disabled || offline} onClick={onRetry} className={primary}>
            <IconRetry className="size-3.5" aria-hidden />
            Retry
          </button>
        ) : sign === 'pending' ? (
          <>
            <span role="status" className="inline-flex h-7 shrink-0 items-center gap-2 rounded-md bg-paper-2 px-3 text-2xs font-medium whitespace-nowrap text-ink-2">
              <span className="relative grid size-1.5 place-items-center" aria-hidden>
                <span className="absolute inset-0 rounded-full bg-waiting motion-safe:animate-[breathe_1.6s_var(--ease-in-out)_infinite]" />
                <span className="size-1.5 rounded-full bg-waiting" />
              </span>
              Finish signing in in your browser…
            </span>
            {login.data?.url && (
              <a href={login.data.url} target="_blank" rel="noreferrer" className={quiet}>
                <IconVisit className="size-3.5" aria-hidden />
                Open sign-in page
              </a>
            )}
            <button type="button" onClick={cancel} className={quiet}>
              Cancel
            </button>
          </>
        ) : (
          <button type="button" onClick={() => start.mutate()} className={primary}>
            <IconLogin className="size-3.5" aria-hidden />
            {sign === 'failed' ? 'Try again' : 'Log in'}
          </button>
        )}
        {hint && <span className="ml-1 min-w-0 truncate text-2xs text-ink-3">{hint}</span>}
      </div>
    </motion.div>
  )
}
