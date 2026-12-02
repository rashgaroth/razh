import { useQuery } from '@tanstack/react-query'
import { Command as CommandPrimitive } from 'cmdk'
import { AnimatePresence, motion } from 'motion/react'
import { useDeferredValue, useMemo, useState } from 'react'
import IconBranch from '~icons/solar/branching-paths-down-bold-duotone'
import IconFolder from '~icons/solar/folder-2-bold-duotone'
import IconFinder from '~icons/solar/folder-open-bold-duotone'
import IconPath from '~icons/solar/folder-path-connect-bold-duotone'
import IconHere from '~icons/solar/folder-with-files-bold-duotone'
import IconSearch from '~icons/solar/magnifer-bold-duotone'
import IconNew from '~icons/solar/pen-new-square-bold-duotone'
import IconPin from '~icons/solar/pin-bold-duotone'
import { Command, CommandGroup, CommandItem, CommandList } from '@/components/ui/command'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useModelInfo } from '@/features/new-session/models'
import { addPending } from '@/features/new-session/pending'
import { loadPrefs, MODES, parseModel } from '@/features/new-session/prefs'
import { hueStyle } from '@/features/sessions/support/hue'
import { api } from '@/lib/api'
import { projectName, tilde } from '@/lib/format'
import type { SessionRow } from '@/lib/types'
import { cn } from '@/lib/utils'
import { ProviderIcon } from './ProviderIcon'

type Place = { path: string; name: string }
type Places = { home: string; pinned: Place[] }
type DirEntry = { name: string; path: string; git: boolean }

const ease = [0.23, 1, 0.32, 1] as const
const item = 'gap-2.5 rounded-md px-2 py-1.5 text-xs data-[selected=true]:bg-paper-2 data-[selected=true]:text-ink'
const heading = '[&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:pt-2 [&_[cmdk-group-heading]]:pb-1 [&_[cmdk-group-heading]]:text-2xs [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:tracking-wide [&_[cmdk-group-heading]]:text-ink-3 [&_[cmdk-group-heading]]:uppercase'
/** Folders listed before typing; searching lists every match. */
const BROWSE = 6

const isPath = (q: string) => q.startsWith('/') || q.startsWith('~')

function matches(place: Place, q: string) {
  const hay = `${place.name} ${place.path}`.toLowerCase()
  return q.toLowerCase().split(/\s+/).every((w) => hay.includes(w))
}

/**
 * The sidebar's new-session button. Opens a folder picker that starts an empty
 * session (like Clear) with the New session page's saved model, effort and mode;
 * the first message typed into the chat creates it. Folders come from four
 * places: the open session's folder, the macOS dialog, a typed path, and the
 * folders RAZH already knows (pinned, then every folder with sessions).
 */
export function NewSessionMenu({
  sessions,
  currentCwd,
  onOpen,
  onNotice,
}: {
  sessions: SessionRow[]
  currentCwd?: string
  onOpen: (sessionId: string) => void
  onNotice: (text: string) => void
}) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState('')
  const q = query.trim()
  const pathMode = isPath(q)

  // Read again on every open: the New session page may have changed them.
  const [prefs, setPrefs] = useState(loadPrefs)
  const { provider, model } = parseModel(prefs.model)
  const info = useModelInfo(prefs.model)
  const effort = info?.supportedEffortLevels?.includes(prefs.effort) ? prefs.effort : undefined
  const modeLabel = MODES.find((m) => m.value === prefs.mode)?.label ?? 'Ask'

  const places = useQuery({ queryKey: ['places'], queryFn: () => api<Places>('/api/fs/places'), enabled: open })
  const home = places.data?.home

  const folders = useMemo(() => {
    const pinned = new Set(places.data?.pinned.map((p) => p.path))
    const seen = new Set<string>()
    const out: (Place & { pinned: boolean; count: number })[] = []
    const counts = new Map<string, number>()
    for (const s of sessions) if (s.cwd && !s.archived) counts.set(s.cwd, (counts.get(s.cwd) ?? 0) + 1)
    // Pinned first, then by each folder's newest session (the list arrives newest first).
    const all = [...(places.data?.pinned ?? []), ...sessions.filter((s) => s.cwd && !s.archived).map((s) => ({ path: s.cwd!, name: projectName(s.cwd) }))]
    for (const p of all) {
      if (seen.has(p.path)) continue
      seen.add(p.path)
      out.push({ ...p, pinned: pinned.has(p.path), count: counts.get(p.path) ?? 0 })
    }
    return out
  }, [places.data, sessions])

  const shownFolders = q
    ? folders.filter((f) => matches(f, q)).slice(0, 40)
    : folders.filter((f) => f.path !== currentCwd).slice(0, BROWSE)

  // Path mode: the typed folder, checked, and the folders inside it.
  const typed = useDeferredValue(pathMode ? q.replace(/(.)\/+$/, '$1') : '')
  const target = useQuery({
    queryKey: ['fs-list', typed],
    queryFn: () => api<{ path: string; git: boolean }>(`/api/fs/list?path=${encodeURIComponent(typed)}`),
    enabled: typed.length > 0,
    retry: false,
  })
  const completeQ = useDeferredValue(pathMode ? q : '')
  const completions = useQuery({
    queryKey: ['fs-complete', completeQ],
    queryFn: () => api<{ entries: DirEntry[] }>(`/api/fs/complete?q=${encodeURIComponent(completeQ)}`),
    enabled: completeQ.length > 0,
    placeholderData: (prev) => prev,
    staleTime: 10_000,
  })
  const entries = pathMode ? (completions.data?.entries ?? []) : []
  const typedOk = pathMode && target.isSuccess && typed.length > 0 ? target.data : undefined

  function reset(next: boolean) {
    setOpen(next)
    if (next) setPrefs(loadPrefs())
    else setQuery('')
  }

  async function start(cwd: string) {
    reset(false)
    let sessionId: string = crypto.randomUUID()
    if (provider === 'codex') {
      // Codex assigns thread ids, so the thread exists before the chat opens.
      try {
        const res = await api<{ sessionId: string }>('/api/codex/threads', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ cwd, model, effort, permissionMode: prefs.mode }),
        })
        sessionId = res.sessionId
      } catch (err) {
        onNotice(err instanceof Error ? err.message.replace(/^\d+ /, '') : 'Could not start Codex.')
        return
      }
    }
    addPending({ sessionId, provider, cwd, model, effort, permissionMode: prefs.mode, prompt: '', createdAt: Date.now() })
    onOpen(sessionId)
  }

  async function chooseInFinder() {
    reset(false)
    try {
      const res = await api<{ path?: string }>('/api/fs/choose', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ start: currentCwd }),
      })
      if (res.path) await start(res.path)
    } catch (err) {
      onNotice(err instanceof Error ? err.message.replace(/^\d+ /, '').replace(/^\{"error":"(.*)"\}$/, '$1') : 'The folder dialog did not open.')
    }
  }

  function descend(path: string) {
    setQuery(`${tilde(path, home)}/`)
  }

  return (
    <Popover open={open} onOpenChange={reset}>
      <Tooltip>
        <TooltipTrigger asChild>
          <PopoverTrigger asChild>
            <button
              type="button"
              aria-label="New session"
              className="squircle pressable grid size-8 shrink-0 place-items-center rounded-md bg-paper-2 text-ink-3 transition-colors duration-150 hover:bg-paper-3 hover:text-ink data-[state=open]:bg-ink data-[state=open]:text-paper"
            >
              <IconNew className="size-4" />
            </button>
          </PopoverTrigger>
        </TooltipTrigger>
        <TooltipContent side="bottom">New session</TooltipContent>
      </Tooltip>

      <PopoverContent align="end" sideOffset={6} className="squircle w-80 overflow-hidden rounded-lg border-hairline bg-paper p-0 shadow-none">
        <Command shouldFilter={false} loop value={selected} onValueChange={setSelected} className="bg-transparent">
          <div className="flex h-9 items-center gap-2 border-b border-hairline px-3">
            <span className="relative grid size-3.5 shrink-0 place-items-center text-ink-3">
              <AnimatePresence initial={false} mode="popLayout">
                <motion.span
                  key={pathMode ? 'path' : 'search'}
                  initial={{ opacity: 0, filter: 'blur(2px)', transform: 'scale(0.9)' }}
                  animate={{ opacity: 1, filter: 'blur(0px)', transform: 'scale(1)' }}
                  exit={{ opacity: 0, filter: 'blur(2px)', transform: 'scale(0.9)' }}
                  transition={{ duration: 0.15, ease }}
                  className="grid"
                >
                  {pathMode ? <IconPath className="size-3.5" /> : <IconSearch className="size-3.5" />}
                </motion.span>
              </AnimatePresence>
            </span>
            <CommandPrimitive.Input
              value={query}
              onValueChange={setQuery}
              spellCheck={false}
              autoComplete="off"
              placeholder="Search folders, or type ~/ or /"
              aria-label="Folder for the new session"
              onKeyDown={(e) => {
                // Tab walks into the highlighted folder, like a shell.
                if (e.key === 'Tab' && !e.shiftKey && pathMode && selected.startsWith('dir:')) {
                  e.preventDefault()
                  descend(selected.slice(4))
                }
              }}
              className={cn('h-full min-w-0 flex-1 bg-transparent text-xs outline-none placeholder:text-ink-3', pathMode && 'font-mono')}
            />
          </div>

          <CommandList className="max-h-80 p-1">
            {!q && (
              <CommandGroup>
                {currentCwd && (
                  <CommandItem value="here" onSelect={() => start(currentCwd)} className={cn(item, 'py-2')}>
                    <IconHere className="box-icon size-4" style={hueStyle(245)} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate">
                        New in <span className="font-semibold">{projectName(currentCwd)}</span>
                      </span>
                      <span className="block truncate font-mono text-2xs text-ink-3">{tilde(currentCwd, home)}</span>
                    </span>
                    <Kbd>⏎</Kbd>
                  </CommandItem>
                )}
                <CommandItem value="finder" onSelect={chooseInFinder} className={item}>
                  <IconFinder className="box-icon size-4" style={hueStyle(40)} />
                  <span className="flex-1">Choose folder…</span>
                  <span className="text-2xs text-ink-3">Finder</span>
                </CommandItem>
                <CommandItem value="path" onSelect={() => setQuery('~/')} className={item}>
                  <IconPath className="box-icon size-4" style={hueStyle(305)} />
                  <span className="flex-1">Enter path…</span>
                  <Kbd>~/</Kbd>
                </CommandItem>
              </CommandGroup>
            )}

            {pathMode && (
              <>
                {typedOk && (
                  <CommandGroup>
                    <CommandItem value={`open:${typedOk.path}`} onSelect={() => start(typedOk.path)} className={cn(item, 'py-2')}>
                      <IconHere className="box-icon size-4" style={hueStyle(245)} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate">
                          Start in <span className="font-semibold">{projectName(typedOk.path)}</span>
                        </span>
                        <span className="block truncate font-mono text-2xs text-ink-3">{tilde(typedOk.path, home)}</span>
                      </span>
                      {typedOk.git && <IconBranch className="size-3.5 text-ink-3" aria-label="Git repository" />}
                    </CommandItem>
                  </CommandGroup>
                )}
                {entries.length > 0 && (
                  <CommandGroup heading="Inside" className={heading}>
                    {entries.map((e) => (
                      <CommandItem key={e.path} value={`dir:${e.path}`} onSelect={() => start(e.path)} className={item}>
                        <IconFolder className="size-3.5 text-ink-3" />
                        <span className="min-w-0 flex-1 truncate font-mono">{e.name}</span>
                        {e.git && <IconBranch className="size-3.5 text-ink-3" aria-label="Git repository" />}
                      </CommandItem>
                    ))}
                  </CommandGroup>
                )}
                {!typedOk && entries.length === 0 && !target.isFetching && !completions.isFetching && (
                  <p className="px-2 py-4 text-center text-xs text-ink-3">No folder at this path.</p>
                )}
              </>
            )}

            {!pathMode && shownFolders.length > 0 && (
              <CommandGroup heading={q ? 'Matching folders' : 'Folders'} className={heading}>
                {shownFolders.map((f) => (
                  <CommandItem key={f.path} value={`folder:${f.path}`} onSelect={() => start(f.path)} className={item}>
                    <IconFolder className="size-3.5 text-ink-3" />
                    <span className="min-w-0 shrink-0 truncate font-medium">{f.name}</span>
                    <span className="min-w-0 flex-1 truncate text-right font-mono text-2xs text-ink-3" dir="rtl">
                      {/* rtl keeps the folder end of a long path visible; the bidi isolate keeps `~/` in place. */}
                      <bdi>{tilde(f.path, home)}</bdi>
                    </span>
                    {f.pinned && <IconPin className="size-3 text-pin" aria-label="Pinned" />}
                  </CommandItem>
                ))}
              </CommandGroup>
            )}
            {!pathMode && q && shownFolders.length === 0 && (
              <p className="px-2 py-4 text-center text-xs text-ink-3">
                No folder matches. Start with <Kbd>~/</Kbd> or <Kbd>/</Kbd> to type a path.
              </p>
            )}
          </CommandList>

          <div className="flex items-center gap-1.5 border-t border-hairline bg-paper-2/60 px-3 py-1.5 text-2xs text-ink-3">
            <ProviderIcon provider={provider} className="size-3" />
            <span className="min-w-0 truncate">
              {info?.displayName ?? 'Default model'} · {modeLabel}
            </span>
            <span className="ml-auto shrink-0">{pathMode ? 'Tab opens · ⏎ starts' : '⏎ starts'}</span>
          </div>
        </Command>
      </PopoverContent>
    </Popover>
  )
}

function Kbd({ children }: { children: string }) {
  return <kbd className="rounded bg-paper-3 px-1 py-px font-mono text-2xs text-ink-3">{children}</kbd>
}
