import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import IconSearch from '~icons/solar/magnifer-bold-duotone'
import IconReload from '~icons/solar/restart-bold-duotone'
import IconSkill from '~icons/solar/magic-stick-bold-duotone'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { api, apiError } from '@/lib/api'
import type { SessionRow } from '@/lib/types'
import { cn } from '@/lib/utils'
import { Box } from '../Box'
import { HUE } from '../hue'
import { McpBox } from './McpBox'
import { matches, type McpList } from './servers'
import { skillOf, type Command } from './skills'

/**
 * The Skills & MCP tab: what this session can use, a filter over both lists,
 * and a button that reloads them from disk without leaving the session. The
 * server list shares its cache with the MCP & Skills page.
 */
export function ToolsPanel({ session, commands }: { session?: SessionRow; commands?: Command[] }) {
  const client = useQueryClient()
  const [filter, setFilter] = useState('')
  const claude = session?.provider !== 'codex'
  const where = { cwd: session?.cwd, sessionId: session?.sessionId }
  const listKey = ['mcp', session?.cwd ?? '', session?.sessionId ?? '']
  const mcp = useQuery({
    queryKey: listKey,
    queryFn: () => api<McpList>(`/api/mcp?${new URLSearchParams({ cwd: session!.cwd!, sessionId: session!.sessionId })}`),
    enabled: !!session?.cwd,
    // Servers still connecting, or a sign-in in the browser, settle on their own; look again until they do.
    refetchInterval: (q) => (q.state.data?.claude.some((s) => s.status === 'pending') || q.state.data?.signingIn?.length ? 3000 : false),
    staleTime: 30_000,
  })
  const reload = useMutation({
    mutationFn: () =>
      api<{ reloaded: 'fresh' | 'in-place' }>('/api/tools/reload', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(where),
      }),
    onSuccess: () => Promise.all(['commands', 'mcp', 'skills'].map((key) => client.invalidateQueries({ queryKey: [key] }))),
  })

  const servers = (claude ? mcp.data?.claude : mcp.data?.codex) ?? []
  const skills = (commands ?? []).filter((c) => !c.builtin).map(skillOf).sort((a, b) => a.name.localeCompare(b.name))
  const shownSkills = skills.filter((s) => matches(filter, s.name, s.description))
  const note = reload.isError
    ? apiError(reload.error)
    : reload.data?.reloaded === 'in-place'
      ? 'Skills reloaded. Servers added to your config load once Remote Control is off.'
      : reload.isSuccess
        ? 'Reloaded. Your next message uses them.'
        : undefined

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-3 [&>*]:shrink-0">
      <div className="space-y-2">
        <div className="flex items-center gap-2">
          <p className="min-w-0 flex-1 truncate text-2xs text-ink-3 tabular">
            {mcp.data && `${servers.length} ${servers.length === 1 ? 'server' : 'servers'}`}
            {mcp.data && commands && claude && ' · '}
            {commands && claude && `${skills.length} ${skills.length === 1 ? 'skill' : 'skills'}`}
          </p>
          {claude && (
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  onClick={() => reload.mutate()}
                  disabled={!session?.cwd || reload.isPending}
                  className="squircle pressable flex h-7 shrink-0 items-center gap-1.5 rounded-md bg-paper px-2.5 text-2xs font-medium ring-1 ring-hairline transition-colors duration-150 ring-inset hover:bg-paper-3 disabled:opacity-60"
                >
                  <IconReload className={cn('size-3.5 text-ink-2', reload.isPending && 'animate-spin motion-reduce:animate-none')} />
                  {reload.isPending ? 'Reloading…' : 'Reload skills & MCPs'}
                </button>
              </TooltipTrigger>
              <TooltipContent side="bottom">Reads skills, plugins and servers from disk again, for this session.</TooltipContent>
            </Tooltip>
          )}
        </div>
        {note && <p className={cn('text-2xs', reload.isError ? 'text-error' : 'text-ink-2')}>{note}</p>}
        <label className="squircle flex h-8 items-center gap-2 rounded-md bg-paper-2 px-2.5 transition-colors duration-150 focus-within:bg-paper-3">
          <IconSearch className="size-3.5 shrink-0 text-ink-3" />
          <input
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            onKeyDown={(e) => e.key === 'Escape' && setFilter('')}
            placeholder="Filter skills and servers"
            aria-label="Filter skills and servers"
            className="min-w-0 flex-1 bg-transparent text-xs outline-none placeholder:text-ink-3"
          />
        </label>
      </div>

      <McpBox
        servers={servers}
        list={mcp.data}
        listKey={listKey}
        where={where}
        filter={filter}
        claude={claude}
        loading={mcp.isPending}
        error={(claude ? mcp.data?.errors.claude : mcp.data?.errors.codex) ?? apiError(mcp.error)}
      />

      {claude && (
        <Box icon={IconSkill} hue={HUE.skills} title="Skills" meta={commands && `${skills.length} available`}>
          {!commands ? (
            <p className="px-3 py-2.5 text-2xs text-ink-3">Looking for skills…</p>
          ) : shownSkills.length === 0 ? (
            <p className="px-3 py-2.5 text-2xs text-ink-3">{filter ? 'No skill matches.' : 'No skills for this folder.'}</p>
          ) : (
            <ul className="max-h-[min(24rem,48vh)] overflow-y-auto overscroll-contain py-1.5">
              {shownSkills.map((s) => (
                <li key={s.name} className="px-3 py-1.5">
                  <p className="flex min-w-0 items-baseline gap-1.5">
                    <span className="truncate font-mono text-2xs text-ink">/{s.name}</span>
                    {s.from && <span className="shrink-0 text-2xs text-ink-3">{s.from}</span>}
                  </p>
                  {s.description && <p className="mt-0.5 line-clamp-2 text-2xs leading-relaxed text-ink-3">{s.description}</p>}
                </li>
              ))}
            </ul>
          )}
        </Box>
      )}
    </div>
  )
}
