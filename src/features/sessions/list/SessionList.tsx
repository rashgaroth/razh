import { useQuery, useQueryClient } from '@tanstack/react-query'
import { AnimatePresence, motion } from 'motion/react'
import { useDeferredValue, useEffect, useMemo, useRef, useState, type ComponentProps } from 'react'
import IconDown from '~icons/solar/alt-arrow-down-bold-duotone'
import IconArchive from '~icons/solar/archive-bold-duotone'
import IconInbox from '~icons/solar/inbox-bold-duotone'
import IconSearch from '~icons/solar/magnifer-bold-duotone'
import IconPin from '~icons/solar/pin-bold-duotone'
import IconAsk from '~icons/solar/question-circle-bold'
import IconApproval from '~icons/solar/shield-warning-bold'
import IconActive from '~icons/solar/play-circle-bold-duotone'
import IconAll from '~icons/solar/widget-bold-duotone'
import IconClaude from '~icons/simple-icons/claude'
import IconCodex from '~icons/simple-icons/openai'
import { EmptyState } from '@/components/EmptyState'
import { RazhMark } from '@/components/RazhMark'
import { Segmented, type SegmentOption } from '@/components/Segmented'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { api } from '@/lib/api'
import { useCommand } from '@/lib/commands'
import { projectName, timeAgo } from '@/lib/format'
import { getPending, pendingRow, removePending, usePendingSessions } from '../new/pending'
import { PROVIDER_LABEL, type Provider, type SessionRow } from '@/lib/types'
import { isUnread, markRead, markUnread, useSeen } from './unread'
import { cn } from '@/lib/utils'
import { listen, type RunStatus } from '@/lib/ws'
import { NewSessionMenu } from './NewSessionMenu'
import { ProviderIcon } from '@/components/ProviderIcon'
import { tagOf, useFolderTags } from './folderTags'
import { GroupMenu, SessionMenu, type ManageAction } from './SessionMenu'

type Filter = 'all' | 'razh' | Provider | 'active' | 'pinned'
const FILTERS: SegmentOption<Filter>[] = [
  { value: 'all', label: 'All sessions', icon: IconAll, iconClass: 'text-ink' },
  { value: 'razh', label: 'RAZH sessions', icon: RazhMark, iconClass: 'text-ink' },
  { value: 'claude', label: 'Claude', icon: IconClaude, iconClass: 'size-3.5 text-claude' },
  { value: 'codex', label: 'Codex', icon: IconCodex, iconClass: 'size-3.5 text-codex' },
  { value: 'active', label: 'Active', icon: IconActive, iconClass: 'text-running' },
  { value: 'pinned', label: 'Pinned', icon: IconPin, iconClass: 'text-pin' },
]
/** What the list says when nothing is left to show: a search miss, the archive, or the picked filter. */
function emptyList(q: string, archived: boolean, filter: Filter): ComponentProps<typeof EmptyState> {
  if (q) return { icon: IconSearch, hue: 250, title: 'No match', children: `No session matches “${q}”.` }
  if (archived) return { icon: IconArchive, hue: 70, title: 'Nothing archived', children: 'Right-click a session or a project to archive it.' }
  switch (filter) {
    case 'all':
      return { icon: IconInbox, hue: 250, title: 'No sessions yet', children: 'Start one with the pen button above.' }
    case 'active':
      return { icon: IconActive, hue: 155, title: 'Nothing running', children: 'Sessions open here or in a terminal show up here.' }
    case 'pinned':
      return { icon: IconPin, hue: 25, title: 'No pinned sessions', children: 'Right-click a session to pin it.' }
    case 'razh':
      return { icon: RazhMark, hue: 300, title: 'Nothing run here yet', children: 'Sessions you start or resume in RAZH show up here.' }
    default:
      return { icon: filter === 'claude' ? IconClaude : IconCodex, hue: filter === 'claude' ? 40 : 180, title: `No ${PROVIDER_LABEL[filter]} sessions yet` }
  }
}

const FILTER_KEY = 'razh:session-filter'
const COLLAPSED_KEY = 'razh:collapsed-projects'
const PINNED_KEY = 'razh:pinned-sessions'

function loadSet(key: string) {
  try {
    const v = JSON.parse(localStorage.getItem(key) ?? '[]')
    return new Set<string>(Array.isArray(v) ? v : [])
  } catch {
    return new Set<string>()
  }
}

/**
 * Sessions alive right now, the ones with a green dot: driven by this app
 * (started or resumed here, not yet closed) or open in a terminal.
 */
const isActive = (s: SessionRow) => s.runStatus !== undefined || s.livePid !== undefined

function keep(s: SessionRow, filter: Filter, pinned: Set<string>) {
  if (filter === 'all') return true
  if (filter === 'active') return isActive(s)
  if (filter === 'pinned') return pinned.has(s.sessionId)
  if (filter === 'razh') return !!s.razh
  return s.provider === filter
}
/** Sessions shown per project before "Show more". */
const PAGE = 5

const ease = [0.23, 1, 0.32, 1] as const

function matches(s: SessionRow, q: string) {
  if (!q) return true
  const hay = `${s.summary} ${s.firstPrompt ?? ''} ${s.gitBranch ?? ''} ${s.cwd ?? ''}`.toLowerCase()
  return q
    .toLowerCase()
    .split(/\s+/)
    .every((word) => hay.includes(word))
}

/** A terminal session whose transcript changed this recently counts as working, not just open. */
const FRESH_MS = 30_000

/**
 * Session state at a glance. Only work in progress breathes: a run here, or a
 * terminal session still writing its transcript. A terminal tab left open at
 * its prompt is a still, hollow green ring. The tooltip says which.
 */
export function StatusDot({ live, status, lastModified, now }: { live: boolean; status?: RunStatus; lastModified?: number; now?: number }) {
  const inTerminal = live && status === undefined
  // `now` is when the session list was fetched, so freshness can lag one 10 s poll behind.
  const terminalWorking = inTerminal && lastModified !== undefined && now !== undefined && now - lastModified < FRESH_MS
  const state =
    status === 'waiting'
      ? { color: 'bg-waiting', pulse: true, label: 'Waiting for you' }
      : status === 'error'
        ? { color: 'bg-error', pulse: false, label: 'Failed' }
        : status === 'running'
          ? { color: 'bg-running', pulse: true, label: 'Working here' }
          : terminalWorking
            ? { color: 'bg-running', pulse: true, label: 'Working in a terminal' }
            : inTerminal
              ? { color: 'ring-[1.5px] ring-running ring-inset', pulse: false, label: 'Open in a terminal, idle' }
              : status === 'idle'
                ? { color: 'bg-ink-3/60', pulse: false, label: 'Open here, idle' }
                : { color: 'bg-hairline', pulse: false, label: undefined }
  const dot = (
    <span className="relative grid size-2 shrink-0 place-items-center" role={state.label ? 'img' : undefined} aria-label={state.label} aria-hidden={!state.label}>
      {state.pulse && <span className={cn('absolute inset-0 rounded-full motion-safe:animate-[breathe_2.4s_var(--ease-in-out)_infinite]', state.color)} />}
      <span className={cn('size-1.5 rounded-full transition-[background-color,box-shadow] duration-200', inTerminal && !terminalWorking && 'size-2', state.color)} />
    </span>
  )
  if (!state.label) return dot
  return (
    <Tooltip>
      <TooltipTrigger asChild>{dot}</TooltipTrigger>
      <TooltipContent side="right">{state.label}</TooltipContent>
    </Tooltip>
  )
}

export function SessionList({ selected, onSelect }: { selected?: string; onSelect: (id: string) => void }) {
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<Filter>(() => {
    const saved = localStorage.getItem(FILTER_KEY)
    return FILTERS.find((f) => f.value === saved)?.value ?? 'all'
  })
  const [pinned, setPinnedState] = useState(() => loadSet(PINNED_KEY))
  const q = useDeferredValue(query.trim())
  const [collapsed, setCollapsedState] = useState(() => loadSet(COLLAPSED_KEY))
  const { colorOf, setColor } = useFolderTags()
  const [shown, setShown] = useState<Record<string, number>>({})
  const [archivedView, setArchivedView] = useState(false)
  const [notice, setNotice] = useState<{ id: number; text: string; undo?: SessionRow[] }>()
  const noticeTimer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const searchRef = useRef<HTMLInputElement>(null)
  // ⌘⇧F: into the search, with what was typed before selected so typing replaces it.
  useCommand('search-sessions', () => {
    searchRef.current?.focus()
    searchRef.current?.select()
  })

  function announce(text: string, undo?: SessionRow[]) {
    clearTimeout(noticeTimer.current)
    setNotice({ id: Date.now(), text, undo })
    noticeTimer.current = setTimeout(() => setNotice(undefined), 6000)
  }

  async function manage(action: ManageAction, rows: SessionRow[]) {
    if (rows.length === 0) return
    try {
      const res = await api<{ done: string[]; skipped: { sessionId: string; reason: string }[] }>('/api/sessions/manage', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action, items: rows.map((r) => ({ sessionId: r.sessionId, provider: r.provider })) }),
      })
      if (action === 'delete') removePending(res.done)
      await queryClient.invalidateQueries({ queryKey: ['sessions'] })
      if (action === 'delete' && selected && res.done.includes(selected)) window.location.replace('#sessions')
      const n = res.done.length
      const verb = { archive: 'Archived', unarchive: 'Restored', delete: 'Deleted' }[action]
      const what = `${verb} ${n} ${n === 1 ? 'session' : 'sessions'}.`
      const skipped = res.skipped.length ? ` ${res.skipped.length} skipped: ${res.skipped[0].reason}` : ''
      const done = new Set(res.done)
      announce(what + skipped, action === 'archive' && n > 0 ? rows.filter((r) => done.has(r.sessionId)) : undefined)
    } catch (err) {
      announce(err instanceof Error ? err.message : 'That did not work.')
    }
  }

  function togglePin(id: string) {
    const next = new Set(pinned)
    if (!next.delete(id)) next.add(id)
    setPinnedState(next)
    localStorage.setItem(PINNED_KEY, JSON.stringify([...next]))
  }

  function setCollapsed(next: Set<string>) {
    setCollapsedState(next)
    localStorage.setItem(COLLAPSED_KEY, JSON.stringify([...next]))
  }
  const toggle = (cwd: string) => {
    const next = new Set(collapsed)
    if (!next.delete(cwd)) next.add(cwd)
    setCollapsed(next)
  }
  const sessions = useQuery({
    queryKey: ['sessions'],
    queryFn: () => api<SessionRow[]>('/api/sessions'),
    refetchInterval: 10_000,
  })

  // Run status changes are pushed over the socket; refresh badges right away.
  const queryClient = useQueryClient()
  useEffect(
    () => listen((e) => e.type === 'status' && void queryClient.invalidateQueries({ queryKey: ['sessions'] })),
    [queryClient],
  )

  const pendings = usePendingSessions()
  const groups = useMemo(() => {
    const byProject = new Map<string, SessionRow[]>()
    // Sessions opened here (New session, Clear) list at once, before their transcript is on disk and polled.
    const listed = new Set(sessions.data?.map((s) => s.sessionId))
    const fresh = sessions.data ? pendings.filter((p) => !listed.has(p.sessionId)).map(pendingRow) : []
    for (const s of [...fresh, ...(sessions.data ?? [])]) {
      if (!matches(s, q) || !keep(s, filter, pinned) || !!s.archived !== archivedView) continue
      const key = s.cwd ?? 'Unknown'
      byProject.set(key, [...(byProject.get(key) ?? []), s])
    }
    // Projects ordered by their most recent session.
    return [...byProject.entries()].sort((a, b) => b[1][0].lastModified - a[1][0].lastModified)
  }, [sessions.data, pendings, q, filter, pinned, archivedView])

  // Tooltips carry the counts the icon-only tabs cannot show.
  const activeCount = sessions.data?.filter(isActive).length ?? 0
  const pinnedCount = sessions.data?.filter((s) => pinned.has(s.sessionId)).length ?? 0
  const tabs = FILTERS.map((f) => {
    const n = f.value === 'active' ? activeCount : f.value === 'pinned' ? pinnedCount : 0
    return n ? { ...f, label: `${f.label} (${n})` } : f
  })
  const byProvider = filter === 'claude' || filter === 'codex'

  // The open session is read while the window is in view; activity that lands while away stays unread.
  const seen = useSeen()
  const openRow = sessions.data?.find((s) => s.sessionId === selected)
  const [inView, setInView] = useState(() => document.visibilityState === 'visible')
  useEffect(() => {
    const onChange = () => setInView(document.visibilityState === 'visible')
    document.addEventListener('visibilitychange', onChange)
    return () => document.removeEventListener('visibilitychange', onChange)
  }, [])
  const openModified = openRow?.lastModified
  useEffect(() => {
    if (selected && openModified !== undefined && inView) markRead(selected, openModified)
  }, [selected, openModified, inView])
  const unread = (s: SessionRow) => s.sessionId !== selected && isUnread(seen, s.sessionId, s.lastModified)
  // Sessions that want the user: a question, an approval, or new activity.
  const calls = (s: SessionRow) => s.asking || s.runStatus === 'waiting' || unread(s)

  // Searching shows every match and opens every project; the limits are for browsing.
  const searching = q.length > 0
  const allCollapsed = groups.length > 0 && groups.every(([cwd]) => collapsed.has(cwd))

  return (
    <div className="flex h-full flex-col">
      <div className="mx-3 mt-3 mb-2 flex items-center gap-1.5">
        <label className="group flex h-8 min-w-0 flex-1 items-center gap-2 rounded-md bg-paper-2 px-2.5 text-ink-3 ring-ink-3/0 transition-[box-shadow] duration-150 focus-within:ring-1 focus-within:ring-ink-3/40">
          <IconSearch className="size-3.5 shrink-0 transition-colors duration-150 group-focus-within:text-ink" />
          <input
            ref={searchRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => e.key === 'Escape' && (query ? setQuery('') : e.currentTarget.blur())}
            placeholder="Search sessions"
            aria-label="Search sessions"
            className="w-full bg-transparent text-xs text-ink outline-none placeholder:text-ink-3"
          />
        </label>
        <NewSessionMenu
          currentCwd={openRow?.cwd ?? getPending(selected)?.cwd}
          currentSessionId={selected}
          onOpen={onSelect}
          onNotice={announce}
        />
      </div>

      <Segmented
        label="Show sessions from"
        value={filter}
        options={tabs}
        onChange={(v) => {
          setFilter(v)
          localStorage.setItem(FILTER_KEY, v)
        }}
        className="mx-3 mb-1 h-8 [&_button]:flex-1 [&_button]:px-2"
      />

      {sessions.isSuccess && (
        <div className="mx-3 flex items-center gap-1 pt-1 text-2xs text-ink-3">
          <span className="mr-auto tabular">
            {archivedView ? 'Archived · ' : ''}
            {groups.length} {groups.length === 1 ? 'project' : 'projects'}
          </span>
          <button
            type="button"
            aria-pressed={archivedView}
            onClick={() => setArchivedView((v) => !v)}
            className={cn(
              'pressable rounded-sm px-1 py-0.5 transition-colors duration-150 hover:text-ink',
              archivedView && 'font-medium text-ink',
            )}
          >
            {archivedView ? 'Back to sessions' : 'Archived'}
          </button>
          {groups.length > 1 && !searching && (
            <button
              type="button"
              onClick={() => setCollapsed(allCollapsed ? new Set() : new Set(groups.map(([cwd]) => cwd)))}
              className="pressable rounded-sm px-1 py-0.5 transition-colors duration-150 hover:text-ink"
            >
              {allCollapsed ? 'Expand all' : 'Collapse all'}
            </button>
          )}
        </div>
      )}

      <AnimatePresence initial={false}>
        {notice && (
          <motion.div
            key={notice.id}
            role="status"
            initial={{ opacity: 0, transform: 'translateY(-4px)' }}
            animate={{ opacity: 1, transform: 'translateY(0px)' }}
            exit={{ opacity: 0, transition: { duration: 0.12 } }}
            transition={{ duration: 0.2, ease }}
            className="squircle mx-3 mt-1.5 flex items-center gap-2 rounded-md bg-paper-2 py-1 pr-1 pl-2.5 text-2xs text-ink-2"
          >
            <span className="min-w-0 flex-1">{notice.text}</span>
            {notice.undo && (
              <button
                type="button"
                onClick={() => {
                  const rows = notice.undo!
                  setNotice(undefined)
                  void manage('unarchive', rows)
                }}
                className="pressable shrink-0 rounded-sm px-1.5 py-0.5 font-medium text-ink hover:bg-paper-3"
              >
                Undo
              </button>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      <div className="flex-1 overflow-y-auto px-2 pb-3">
        {sessions.isPending && <ListSkeleton />}
        {sessions.isError && <p className="px-2 py-6 text-xs text-error">Could not load sessions. {sessions.error.message}</p>}
        {sessions.isSuccess && groups.length === 0 && (
          <div className="flex h-full">
            <EmptyState {...emptyList(q, archivedView, filter)} />
          </div>
        )}

        {groups.map(([cwd, rows], gi) => {
          const open = searching || !collapsed.has(cwd)
          // The selected session is never hidden behind "Show more".
          const selectedAt = rows.findIndex((r) => r.sessionId === selected)
          const limit = searching ? rows.length : Math.max(shown[cwd] ?? PAGE, selectedAt + 1)
          const visible = rows.slice(0, limit)
          const left = rows.length - visible.length
          const tag = tagOf(colorOf(cwd))
          return (
            <motion.section
              key={cwd}
              initial={{ opacity: 0, transform: 'translateY(6px)' }}
              animate={{ opacity: 1, transform: 'translateY(0px)' }}
              transition={{ duration: 0.25, ease, delay: Math.min(gi, 8) * 0.035 }}
              // A tagged project sits on a faint wash of its color, so its rows read as one place; untagged ones stay bare.
              className={cn('mt-2 transition-colors duration-200', tag && `squircle -mx-1 rounded-lg px-1 pt-1.5 pb-1 ${tag.group}`)}
            >
              <h3>
                <GroupMenu name={projectName(cwd)} rows={rows} onManage={manage} tag={{ color: tag?.color, pick: (c) => setColor(cwd, c) }}>
                  <button
                    type="button"
                    onClick={() => toggle(cwd)}
                    disabled={searching}
                    aria-expanded={open}
                    className="group flex w-full items-center gap-1 rounded-sm px-2 pb-1 text-2xs font-medium tracking-wide text-ink-3 uppercase transition-colors duration-150 hover:text-ink disabled:hover:text-ink-3"
                  >
                    <IconDown
                      className={cn('-ml-1 size-3 shrink-0 transition-transform duration-200 ease-out', !open && '-rotate-90')}
                      aria-hidden
                    />
                    {tag && <span role="img" aria-label={`${tag.label} tag`} className={cn('ml-0.5 size-2 shrink-0 rounded-full transition-colors duration-200', tag.dot)} />}
                    <span className={cn('truncate', tag && 'text-ink-2')}>{projectName(cwd)}</span>
                    {!open && rows.some(calls) && <span className="size-1.5 shrink-0 rounded-full bg-unread" aria-label="Has unread or waiting sessions" role="img" />}
                    <span className="ml-auto tabular">{rows.length}</span>
                  </button>
                </GroupMenu>
              </h3>
              <AnimatePresence initial={false}>
                {open && (
                  <motion.div
                    key="rows"
                    // Clip only while the height moves, so the active pill can glide between projects.
                    initial={{ height: 0, opacity: 0, overflow: 'hidden' }}
                    animate={{ height: 'auto', opacity: 1, transitionEnd: { overflow: 'visible' } }}
                    exit={{ height: 0, opacity: 0, overflow: 'hidden' }}
                    transition={{ duration: 0.22, ease }}
                  >
                    <ul>
                      <AnimatePresence initial={false}>
                        {visible.map((s, i) => {
                          const active = s.sessionId === selected
                          return (
                            <motion.li
                              key={s.sessionId}
                              layout="position"
                              initial={{ opacity: 0, transform: 'translateY(-4px)' }}
                              animate={{ opacity: 1, transform: 'translateY(0px)' }}
                              exit={{ opacity: 0 }}
                              // Rows revealed by "Show more" cascade in; the first page is already there.
                              transition={{ duration: 0.2, ease, delay: i >= PAGE ? ((i % PAGE) * 0.03) : 0 }}
                            >
                              <SessionMenu
                                row={s}
                                onManage={manage}
                                pinned={pinned.has(s.sessionId)}
                                onPin={() => togglePin(s.sessionId)}
                                unread={unread(s)}
                                onRead={() => (unread(s) ? markRead(s.sessionId, s.lastModified) : markUnread(s.sessionId))}
                              >
                                <button
                                  type="button"
                                  onClick={() => onSelect(s.sessionId)}
                                  aria-current={active ? 'true' : undefined}
                                  data-plan-row={s.plan ? '' : undefined}
                                  className={cn(
                                    'plan-row pressable relative flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-left outline-none',
                                    'hover:bg-paper-2 focus-visible:bg-paper-2',
                                    active && 'text-paper hover:bg-transparent',
                                  )}
                                >
                                  {active && (
                                    <motion.span
                                      layoutId="session-active"
                                      transition={{ type: 'spring', duration: 0.35, bounce: 0.12 }}
                                      className="squircle absolute inset-0 rounded-md bg-ink"
                                    />
                                  )}
                                  <StatusDot live={s.livePid !== undefined} status={s.runStatus} lastModified={s.lastModified} now={sessions.dataUpdatedAt} />
                                  <span className="relative min-w-0 flex-1">
                                    <span className="flex items-center gap-1.5">
                                      {!byProvider && (
                                        <Tooltip>
                                          <TooltipTrigger asChild>
                                            <span className="shrink-0">
                                              <ProviderIcon provider={s.provider} onInk={active} className="size-3" />
                                            </span>
                                          </TooltipTrigger>
                                          <TooltipContent side="right">{PROVIDER_LABEL[s.provider]}</TooltipContent>
                                        </Tooltip>
                                      )}
                                      <span className={cn('truncate text-xs', unread(s) ? 'font-semibold' : 'font-medium')}>{s.summary}</span>
                                      <span className="ml-auto flex shrink-0 items-center gap-1.5">
                                        {pinned.has(s.sessionId) && filter !== 'pinned' && (
                                          <IconPin aria-label="Pinned" role="img" className={cn('size-3', active ? 'text-paper/70' : 'text-pin')} />
                                        )}
                                        <AnimatePresence initial={false}>
                                          {unread(s) && (
                                            <motion.span
                                              key="unread"
                                              role="img"
                                              aria-label="Unread"
                                              initial={{ opacity: 0, transform: 'scale(0.5)' }}
                                              animate={{ opacity: 1, transform: 'scale(1)', transition: { duration: 0.2, ease } }}
                                              exit={{ opacity: 0, transform: 'scale(0.5)', transition: { duration: 0.12, ease } }}
                                              className="size-2 rounded-full bg-unread"
                                            />
                                          )}
                                        </AnimatePresence>
                                      </span>
                                    </span>
                                    <span className={cn('flex min-w-0 items-center gap-1 text-2xs', active ? 'text-paper/70' : 'text-ink-3')}>
                                      <Calls row={s} active={active} />
                                      <span className="truncate">
                                      {s.gitBranch && s.gitBranch !== 'HEAD' ? `${s.gitBranch} · ` : ''}
                                      {timeAgo(s.lastModified)}
                                      </span>
                                    </span>
                                  </span>
                                </button>
                              </SessionMenu>
                            </motion.li>
                          )
                        })}
                      </AnimatePresence>
                    </ul>
                    {left > 0 && (
                      <button
                        type="button"
                        onClick={() => setShown((m) => ({ ...m, [cwd]: limit + PAGE }))}
                        className="pressable mt-0.5 flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-left text-2xs text-ink-3 transition-colors duration-150 hover:bg-paper-2 hover:text-ink"
                      >
                        <IconDown className="size-3 shrink-0" aria-hidden />
                        <span className="font-medium">Show {Math.min(PAGE, left)} more</span>
                        <span className="ml-auto tabular">{left} left</span>
                      </button>
                    )}
                  </motion.div>
                )}
              </AnimatePresence>
            </motion.section>
          )
        })}
      </div>
    </div>
  )
}

/**
 * What a run needs from the user and its mode, ahead of the branch and time.
 * Icons carry the hue; the words stay legible on the row and on the active pill.
 */
function Calls({ row, active }: { row: SessionRow; active: boolean }) {
  const strong = active ? 'text-paper' : 'text-ink'
  const need = row.asking ? { Icon: IconAsk, text: 'Asks you' } : row.runStatus === 'waiting' ? { Icon: IconApproval, text: 'Needs approval' } : undefined
  if (!need && !row.plan) return null
  return (
    <>
      {need && (
        <span className={cn('flex shrink-0 items-center gap-1 font-medium', strong)}>
          <need.Icon className="size-3 text-waiting" aria-hidden />
          {need.text}
        </span>
      )}
      {need && row.plan && <span aria-hidden>·</span>}
      {row.plan && <span className={cn('shrink-0 font-medium', active ? 'text-paper' : 'text-plan')}>Plan</span>}
      <span aria-hidden>·</span>
    </>
  )
}

function ListSkeleton() {
  return (
    <div className="space-y-2 px-2 pt-3" aria-hidden>
      {Array.from({ length: 8 }, (_, i) => (
        <div key={i} className="flex items-center gap-2.5 py-1">
          <span className="size-1.5 rounded-full bg-paper-3" />
          <span className="flex-1 space-y-1.5">
            <span className="block h-2.5 rounded-full bg-paper-3" style={{ width: `${55 + ((i * 37) % 40)}%` }} />
            <span className="block h-2 w-1/4 rounded-full bg-paper-2" />
          </span>
        </div>
      ))}
    </div>
  )
}
