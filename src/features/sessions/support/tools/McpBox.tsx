import { useMutation, useQueryClient, type QueryKey } from '@tanstack/react-query'
import IconKey from '~icons/solar/key-minimalistic-bold-duotone'
import IconPlug from '~icons/solar/plug-circle-bold-duotone'
import IconWait from '~icons/solar/refresh-circle-bold-duotone'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { api, apiError } from '@/lib/api'
import { cn } from '@/lib/utils'
import { Box } from '../Box'
import { HUE } from '../hue'
import { nameOf, serverGroups, STATUS, type McpList, type Server } from './servers'

/** The tallest the list grows before it scrolls, so the Skills box below stays in reach. */
const LIST_HEIGHT = 'max-h-[min(24rem,48vh)]'

/**
 * The session's MCP servers, grouped by what they need from the user: those
 * waiting for a sign-in come first, each with an Authenticate button that
 * opens the browser on this Mac. Scrolls past a set height.
 */
export function McpBox({
  servers,
  list,
  listKey,
  where,
  filter,
  claude,
  loading,
  error,
}: {
  servers: Server[]
  list?: McpList
  /** The query the list lives in, so a sign-in's answer replaces it. */
  listKey: QueryKey
  /** The folder and session a sign-in runs for. */
  where: { cwd?: string; sessionId?: string }
  filter: string
  claude: boolean
  loading: boolean
  error?: string
}) {
  const client = useQueryClient()
  const login = useMutation({
    mutationFn: (name: string) =>
      api<McpList>('/api/mcp/action', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ provider: 'claude', name, action: 'login', ...where }),
      }),
    onSuccess: (next) => client.setQueryData(listKey, next),
  })
  const waiting = new Set(list?.signingIn ?? [])
  const groups = serverGroups(servers, filter)
  const connected = servers.filter((s) => s.status === 'connected').length

  return (
    <Box icon={IconPlug} hue={HUE.output} title="MCP servers" meta={list && `${connected} of ${servers.length} connected`}>
      {loading ? (
        <p className="px-3 pb-2.5 text-2xs text-ink-3">Looking for servers…</p>
      ) : error ? (
        <p className="px-3 pb-2.5 text-2xs text-error">{error}</p>
      ) : groups.length === 0 ? (
        <p className="px-3 pb-2.5 text-2xs text-ink-3">{filter ? 'No server matches.' : 'No servers set up for this folder.'}</p>
      ) : (
        <div className={cn(LIST_HEIGHT, 'overflow-y-auto overscroll-contain border-t border-hairline pb-1.5')}>
          {groups.map((g) => (
            <section key={g.label} aria-label={g.label}>
              {/* Stays at the top while its rows scroll under it, so a long list keeps its bearings. */}
              <h4 className="sticky top-0 z-10 flex items-baseline gap-1.5 bg-paper px-3 pt-2.5 pb-1 text-2xs font-medium tracking-wide text-ink-3 uppercase">
                {g.label}
                <span className="font-normal tabular normal-case">{g.items.length}</span>
              </h4>
              <ul>
                {g.items.map((s) => (
                  <ServerRow
                    key={s.name}
                    server={s}
                    signingIn={waiting.has(s.name) || (login.isPending && login.variables === s.name)}
                    loginError={login.isError && login.variables === s.name ? apiError(login.error) : undefined}
                    onLogin={claude ? () => login.mutate(s.name) : undefined}
                  />
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </Box>
  )
}

function ServerRow({ server: s, signingIn, loginError, onLogin }: { server: Server; signingIn: boolean; loginError?: string; onLogin?: () => void }) {
  const { name, from } = nameOf(s)
  const why = s.status === 'failed' ? s.error : undefined
  const row = (
    <div tabIndex={why ? 0 : undefined} className="flex h-8 items-center gap-2.5 px-3 outline-none focus-visible:bg-paper-2">
      <span aria-hidden className={cn('size-1.5 shrink-0 rounded-full', STATUS[s.status].dot)} />
      <span className="flex min-w-0 flex-1 items-baseline gap-1.5">
        <span className="truncate text-xs">{name}</span>
        {from && <span className="shrink-0 text-2xs text-ink-3">{from}</span>}
      </span>
      {s.status === 'needs-auth' && onLogin ? (
        <button
          type="button"
          onClick={onLogin}
          disabled={signingIn}
          aria-label={signingIn ? `Waiting for the browser to sign in to ${name}` : `Authenticate ${name}`}
          className="squircle pressable flex h-6 shrink-0 items-center gap-1 rounded-md bg-paper-2 px-2 text-2xs font-medium text-ink-2 transition-colors duration-150 hover:bg-paper-3 hover:text-ink disabled:text-ink-3 disabled:hover:bg-paper-2"
        >
          {signingIn ? <IconWait className="size-3 animate-spin motion-reduce:animate-none" /> : <IconKey className="size-3" />}
          {signingIn ? 'In browser…' : 'Authenticate'}
        </button>
      ) : (
        <span className="shrink-0 text-2xs text-ink-3 tabular">
          {s.status === 'connected' ? `${s.tools.length} ${s.tools.length === 1 ? 'tool' : 'tools'}` : STATUS[s.status].label}
        </span>
      )}
    </div>
  )
  return (
    <li>
      {why ? (
        <Tooltip>
          <TooltipTrigger asChild>{row}</TooltipTrigger>
          <TooltipContent side="left" className="max-w-72">
            {why}
          </TooltipContent>
        </Tooltip>
      ) : (
        row
      )}
      {loginError && <p className="px-3 pb-1.5 pl-7 text-2xs text-error">{loginError}</p>}
    </li>
  )
}
