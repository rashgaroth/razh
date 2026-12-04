import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useRef, useState } from 'react'
import { useDefaultLayout } from 'react-resizable-panels'
import IconSearch from '~icons/solar/magnifer-bold-duotone'
import IconPlug from '~icons/solar/plug-circle-bold-duotone'
import { EmptyState } from '@/components/EmptyState'
import { Segmented } from '@/components/Segmented'
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from '@/components/ui/resizable'
import { ProviderIcon } from '@/components/ProviderIcon'
import { api } from '@/lib/api'
import { projectName } from '@/lib/format'
import { cn } from '@/lib/utils'
import { ContextPicker } from './ContextPicker'
import { McpDetail, type McpActionName } from './McpDetail'
import {
  STATUS,
  matches,
  mcpGroups,
  mcpKey,
  shortName,
  skillGroups,
  skillKey,
  target,
  type Context,
  type McpList,
  type McpServer,
  type McpState,
  type Skill,
} from './model'
import { SkillDetail } from './SkillDetail'

type Tab = 'mcp' | 'skills'
const CONTEXT_KEY = 'razh:tools-context'
const TAB_KEY = 'razh:tools-tab'
const ease = [0.23, 1, 0.32, 1] as const

function loadContext(): Context {
  try {
    const c = JSON.parse(localStorage.getItem(CONTEXT_KEY) ?? '{}')
    return { cwd: typeof c.cwd === 'string' ? c.cwd : undefined, sessionId: typeof c.sessionId === 'string' ? c.sessionId : undefined }
  } catch {
    return {}
  }
}

const params = (c: Context) => new URLSearchParams({ ...(c.cwd ? { cwd: c.cwd } : {}), ...(c.sessionId ? { sessionId: c.sessionId } : {}) })

function Dot({ state }: { state: McpState }) {
  const s = STATUS[state]
  return (
    <span className="relative grid size-2 shrink-0 place-items-center" role="img" aria-label={s.label}>
      {s.pulse && <span className={cn('absolute inset-0 rounded-full motion-safe:animate-[breathe_2.4s_var(--ease-in-out)_infinite]', s.dot)} />}
      <span className={cn('rounded-full transition-[background-color,box-shadow] duration-200', s.dot.startsWith('ring') ? 'size-2' : 'size-1.5', s.dot)} />
    </span>
  )
}

/** Seconds since mount, for waits with no known end. */
function Elapsed() {
  const [n, setN] = useState(0)
  useEffect(() => {
    const t = setInterval(() => setN((v) => v + 1), 1000)
    return () => clearInterval(t)
  }, [])
  return <span className="tabular">{n}s</span>
}

const rowClass = (active: boolean) =>
  cn(
    'pressable relative flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-left outline-none',
    'hover:bg-paper-2 focus-visible:bg-paper-2',
    active && 'text-paper hover:bg-transparent focus-visible:bg-transparent',
  )

function Pill() {
  return <motion.span layoutId="tools-active" transition={{ type: 'spring', duration: 0.35, bounce: 0.12 }} className="squircle absolute inset-0 rounded-md bg-ink" />
}

/**
 * MCP & Skills: every MCP server and skill this Mac has, for every project,
 * one project, or one session running here. The list picks, the right pane
 * previews and manages.
 */
export function Tools() {
  const queryClient = useQueryClient()
  const layout = useDefaultLayout({ id: 'tools-layout', storage: localStorage })
  const [ctx, setCtxState] = useState(loadContext)
  const [tab, setTabState] = useState<Tab>(() => (localStorage.getItem(TAB_KEY) === 'skills' ? 'skills' : 'mcp'))
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState<string>()
  const search = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)

  const setCtx = (c: Context) => {
    setCtxState(c)
    localStorage.setItem(CONTEXT_KEY, JSON.stringify(c))
  }
  const setTab = (t: Tab) => {
    setTabState(t)
    localStorage.setItem(TAB_KEY, t)
  }

  const mcpQueryKey = ['mcp', ctx.cwd ?? '', ctx.sessionId ?? '']
  const mcp = useQuery({
    queryKey: mcpQueryKey,
    queryFn: () => api<McpList>(`/api/mcp?${params(ctx)}`),
    // Servers still connecting settle on their own; look again while any are.
    refetchInterval: (q) => (q.state.data?.claude.some((s) => s.status === 'pending') ? 4000 : false),
    staleTime: 30_000,
  })
  const skills = useQuery({
    queryKey: ['skills', ctx.cwd ?? ''],
    queryFn: () => api<Skill[]>(`/api/skills?${params({ cwd: ctx.cwd })}`),
    staleTime: 30_000,
  })

  const action = useMutation({
    mutationFn: (v: { server: McpServer; action: McpActionName }) =>
      api<McpList>('/api/mcp/action', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ provider: v.server.provider, name: v.server.name, action: v.action, ...ctx }),
      }),
    onSuccess: (list) => queryClient.setQueryData(mcpQueryKey, list),
  })

  // `/` jumps to search from anywhere on the page.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLElement && e.target.closest('input, textarea, [contenteditable]')
      if (e.key === '/' && !typing && !e.metaKey && !e.ctrlKey) {
        e.preventDefault()
        search.current?.focus()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const q = query.trim()
  const servers = mcp.data
    ? mcpGroups(mcp.data, !!ctx.cwd)
        .map((g) => ({ ...g, items: g.items.filter((s) => matches(q, s.name, target(s), s.scope, ...s.tools.map((t) => t.name))) }))
        .filter((g) => g.items.length > 0)
    : []
  const skillList = skills.data
    ? skillGroups(skills.data)
        .map((g) => ({ ...g, items: g.items.filter((s) => matches(q, s.name, s.description, s.plugin)) }))
        .filter((g) => g.items.length > 0)
    : []
  const mcpCount = (mcp.data?.claude.length ?? 0) + (mcp.data?.codex.length ?? 0)

  // The picked row, or the first one, so the preview is never empty while the list has rows.
  const keys = tab === 'mcp' ? servers.flatMap((g) => g.items.map(mcpKey)) : skillList.flatMap((g) => g.items.map(skillKey))
  const current = selected && keys.includes(selected) ? selected : keys[0]
  const server = tab === 'mcp' ? servers.flatMap((g) => g.items).find((s) => mcpKey(s) === current) : undefined
  const skill = tab === 'skills' ? skillList.flatMap((g) => g.items).find((s) => skillKey(s) === current) : undefined

  function onListKey(e: React.KeyboardEvent) {
    const delta = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0
    if (!delta) return
    e.preventDefault()
    const rows = [...(listRef.current?.querySelectorAll<HTMLButtonElement>('[data-row]') ?? [])]
    const at = rows.findIndex((r) => r.dataset.key === current)
    const next = rows[Math.min(rows.length - 1, Math.max(0, at + delta))]
    if (next) {
      next.focus()
      setSelected(next.dataset.key)
    }
  }

  const where = ctx.cwd ? projectName(ctx.cwd) : 'your home folder'
  const plugin = server?.plugin ?? skill?.plugin
  const impact = plugin
    ? { skills: skills.data?.filter((s) => s.plugin === plugin).length ?? 0, servers: mcp.data?.claude.filter((s) => s.plugin === plugin).length ?? 0 }
    : undefined
  const busy = action.isPending && action.variables && server && mcpKey(action.variables.server) === mcpKey(server) ? action.variables.action : undefined
  const actionError = action.isError && action.variables && server && mcpKey(action.variables.server) === mcpKey(server) ? action.error.message.replace(/^\d{3}\s+/, '') : undefined

  return (
    <ResizablePanelGroup orientation="horizontal" defaultLayout={layout.defaultLayout} onLayoutChanged={layout.onLayoutChanged}>
      <ResizablePanel id="tools-list" defaultSize="30" minSize={280} maxSize="45">
        <div className="flex h-full flex-col">
          <div className="space-y-2 px-3 pt-3 pb-2">
            <ContextPicker value={ctx} onChange={setCtx} />
            <Segmented
              label="Show"
              value={tab}
              onChange={setTab}
              options={[
                { value: 'mcp', label: mcp.data ? `MCP servers ${mcpCount}` : 'MCP servers' },
                { value: 'skills', label: skills.data ? `Skills ${skills.data.length}` : 'Skills' },
              ]}
              className="flex w-full [&_button]:flex-1"
            />
            <label className="group flex h-8 items-center gap-2 rounded-md bg-paper-2 px-2.5 text-ink-3 ring-ink-3/0 transition-[box-shadow] duration-150 focus-within:ring-1 focus-within:ring-ink-3/40">
              <IconSearch className="size-3.5 shrink-0 transition-colors duration-150 group-focus-within:text-ink" />
              <input
                ref={search}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'ArrowDown') {
                    e.preventDefault()
                    listRef.current?.querySelector<HTMLButtonElement>('[data-row]')?.focus()
                  }
                  if (e.key === 'Escape') setQuery('')
                }}
                placeholder={tab === 'mcp' ? 'Search servers and tools' : 'Search skills'}
                aria-label="Search"
                className="w-full bg-transparent text-xs text-ink outline-none placeholder:text-ink-3"
              />
              <kbd className="font-mono text-2xs text-ink-3">/</kbd>
            </label>
          </div>

          <div ref={listRef} onKeyDown={onListKey} className="flex-1 overflow-y-auto px-2 pb-3">
            {tab === 'mcp' && mcp.isPending && (
              <p className="px-2 py-6 text-xs text-ink-3">
                Reading servers in {where}… <Elapsed />
              </p>
            )}
            {tab === 'mcp' && mcp.isError && (
              <div className="space-y-2 px-2 py-6 text-xs">
                <p className="text-error">Could not read the servers. {mcp.error.message}</p>
                <button type="button" onClick={() => void mcp.refetch()} className="pressable rounded-md bg-paper-2 px-2.5 py-1 font-medium hover:bg-paper-3">
                  Retry
                </button>
              </div>
            )}
            {tab === 'mcp' && mcp.data?.errors.claude && <p className="px-2 pt-2 text-2xs text-error">Claude: {mcp.data.errors.claude}</p>}
            {tab === 'mcp' && mcp.data?.errors.codex && <p className="px-2 pt-2 text-2xs text-ink-3">Codex: {mcp.data.errors.codex}</p>}
            {tab === 'skills' && skills.isPending && <p className="px-2 py-6 text-xs text-ink-3">Reading skills…</p>}
            {tab === 'skills' && skills.isError && <p className="px-2 py-6 text-xs text-error">Could not read skills. {skills.error.message}</p>}
            {q && keys.length === 0 && (mcp.data || skills.data) && (
              <EmptyState icon={IconSearch} hue={250} title="No match">
                Nothing matches “{q}”.
              </EmptyState>
            )}

            {tab === 'mcp' &&
              servers.map((g) => (
                <section key={g.key} className="mt-2">
                  <h3 className="flex items-center px-2 pb-1 text-2xs font-medium tracking-wide text-ink-3 uppercase">
                    <span>{g.label}</span>
                    <span className="ml-auto tabular">{g.items.length}</span>
                  </h3>
                  <ul>
                    {g.items.map((s) => {
                      const key = mcpKey(s)
                      const active = key === current
                      const off = s.status !== 'connected' && s.status !== 'configured'
                      return (
                        <li key={key}>
                          <button type="button" data-row data-key={key} onClick={() => setSelected(key)} aria-current={active ? 'true' : undefined} className={rowClass(active)}>
                            {active && <Pill />}
                            <Dot state={s.status} />
                            <span className="relative min-w-0 flex-1">
                              <span className="flex items-center gap-1.5">
                                <span className={cn('truncate text-xs font-medium', s.status === 'disabled' && !active && 'text-ink-3')}>{shortName(s)}</span>
                                {s.provider === 'codex' && <ProviderIcon provider="codex" onInk={active} className="size-3 shrink-0" />}
                              </span>
                              <span className={cn('block truncate text-2xs', active ? 'text-paper/70' : 'text-ink-3')}>
                                {[s.plugin, off ? STATUS[s.status].label : undefined, target(s)].filter(Boolean).join(' · ')}
                              </span>
                            </span>
                            {s.tools.length > 0 && <span className={cn('relative text-2xs tabular', active ? 'text-paper/70' : 'text-ink-3')}>{s.tools.length}</span>}
                          </button>
                        </li>
                      )
                    })}
                  </ul>
                </section>
              ))}

            {tab === 'skills' && skills.data && !q && ctx.cwd && !skills.data.some((s) => s.source === 'project') && (
              <p className="px-2 pt-2 text-2xs text-ink-3">No skills in this project's .claude/skills.</p>
            )}
            {tab === 'skills' &&
              skillList.map((g) => (
                <section key={g.key} className="mt-2">
                  <h3 className="flex items-center px-2 pb-1 text-2xs font-medium tracking-wide text-ink-3 uppercase">
                    <span className="truncate">{g.label}</span>
                    <span className="ml-auto tabular">{g.items.length}</span>
                  </h3>
                  <ul>
                    {g.items.map((s) => {
                      const key = skillKey(s)
                      const active = key === current
                      return (
                        <li key={key}>
                          <button type="button" data-row data-key={key} onClick={() => setSelected(key)} aria-current={active ? 'true' : undefined} className={rowClass(active)}>
                            {active && <Pill />}
                            <span className="relative min-w-0 flex-1">
                              <span className="flex items-center gap-1.5">
                                <span className="truncate text-xs font-medium">{s.name}</span>
                                {s.source === 'codex' && <ProviderIcon provider="codex" onInk={active} className="size-3 shrink-0" />}
                              </span>
                              {s.description && <span className={cn('block truncate text-2xs', active ? 'text-paper/70' : 'text-ink-3')}>{s.description}</span>}
                            </span>
                          </button>
                        </li>
                      )
                    })}
                  </ul>
                </section>
              ))}
          </div>
        </div>
      </ResizablePanel>
      <ResizableHandle />
      <ResizablePanel id="tools-preview" minSize={360}>
        <div className="h-full overflow-y-auto">
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={current ?? 'none'}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0, transition: { duration: 0.08 } }}
              transition={{ duration: 0.15, ease }}
            >
              {server ? (
                <McpDetail server={server} cwd={ctx.cwd} impact={impact} busy={busy} error={actionError} onAction={(a) => action.mutate({ server, action: a })} />
              ) : skill ? (
                <SkillDetail skill={skill} cwd={ctx.cwd} impact={impact} />
              ) : (
                <div className="flex h-[60vh]">
                  <EmptyState icon={IconPlug} hue={200} title="Nothing picked">
                    Pick a server or a skill to preview it.
                  </EmptyState>
                </div>
              )}
            </motion.div>
          </AnimatePresence>
        </div>
      </ResizablePanel>
    </ResizablePanelGroup>
  )
}
