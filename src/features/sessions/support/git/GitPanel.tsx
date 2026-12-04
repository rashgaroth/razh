import { useQueryClient } from '@tanstack/react-query'
import { motion } from 'motion/react'
import { useState } from 'react'
import IconRefresh from '~icons/solar/restart-bold-duotone'
import IconDown from '~icons/solar/alt-arrow-down-bold-duotone'
import IconPull from '~icons/solar/cloud-download-bold-duotone'
import IconPush from '~icons/solar/cloud-upload-bold-duotone'
import IconFolderGit from '~icons/solar/folder-git-bold-duotone'
import IconChanges from '~icons/solar/git-diff-bold-duotone'
import IconHistory from '~icons/solar/history-bold-duotone'
import IconPulls from '~icons/solar/git-pull-request-bold-duotone'
import IconActions from '~icons/solar/rocket-2-bold-duotone'
import IconFetch from '~icons/solar/refresh-bold-duotone'
import { EmptyState } from '@/components/EmptyState'
import { Segmented } from '@/components/Segmented'
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from '@/components/ui/command'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { shortPath, timeAgo } from '@/lib/format'
import type { Provider } from '@/lib/types'
import { cn } from '@/lib/utils'
import { BranchPicker } from './BranchPicker'
import { ChangesTab } from './ChangesTab'
import { ActionsTab } from './ActionsTab'
import { HistoryTab } from './HistoryTab'
import { PullsTab } from './PullsTab'
import { gitError, isActive, useGitAction, useRepo, useRuns, useStatus, type GitActionBody, type GitStatus, type Repo } from './model'

type Tab = 'changes' | 'history' | 'pulls' | 'actions'
const TABS: Tab[] = ['changes', 'history', 'pulls', 'actions']
type Sync = 'fetch' | 'pull' | 'push'
const TAB_KEY = 'razh:git-tab'

/**
 * The Context panel's Git tab: the repo the session works in (or one of the
 * repos inside its folder), its branch, one sync button that says what it
 * will do, then Changes and History. Loaded on demand.
 */
export default function GitPanel({ cwd, live, provider }: { cwd?: string; live: boolean; provider: Provider }) {
  const { repos, list, repo, pick } = useRepo(cwd)

  if (!cwd)
    return (
      <EmptyState icon={IconFolderGit} hue={25} title="No session open">
        Open a session to see its repository.
      </EmptyState>
    )
  if (repos.isPending) return <Note>Looking for repositories…</Note>
  if (repos.isError) return <Note error>{gitError(repos.error)}</Note>
  if (!repo)
    return (
      <EmptyState icon={IconFolderGit} hue={25} title="No git repository">
        Nothing in <span className="font-mono text-ink-2">{shortPath(cwd)}</span> or the folders right inside it.
      </EmptyState>
    )

  return (
    <Repository
      key={repo.path}
      repo={repo}
      repos={list}
      live={live}
      provider={provider}
      onPick={pick}
    />
  )
}

function Note({ children, error }: { children: React.ReactNode; error?: boolean }) {
  return <p className={cn('px-4 py-5 text-xs', error ? 'text-error' : 'text-ink-3')}>{children}</p>
}

function Repository({ repo, repos, live, provider, onPick }: { repo: Repo; repos: Repo[]; live: boolean; provider: Provider; onPick: (r: Repo) => void }) {
  const status = useStatus(repo.path, live && 4_000)
  const act = useGitAction(repo.path)
  const [tab, setTab] = useState<Tab>(() => TABS.find((t) => t === localStorage.getItem(TAB_KEY)) ?? 'changes')
  const s = status.data
  // The branch's newest run marks the Actions segment: breathing while it runs, red when it failed.
  const latest = useRuns(repo.path, s?.branch || undefined, live && 30_000).data?.[0]
  const runDot: { dot?: 'running' | 'error'; badgeLabel?: string } = !latest
    ? {}
    : isActive(latest)
      ? { dot: 'running', badgeLabel: 'a run in progress' }
      : ['failure', 'timed_out', 'startup_failure'].includes(latest.conclusion)
        ? { dot: 'error', badgeLabel: 'the latest run failed' }
        : {}
  const changes = s?.files.length ?? 0
  // Branch switches and syncs share one error line; a stage or commit reports in its own tab.
  const running = act.isPending ? act.variables.action : undefined
  const run = (b: GitActionBody) => act.mutate(b)

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="shrink-0 space-y-2 px-3 pt-3">
        <RepoPicker repo={repo} repos={repos} onPick={onPick} />
        <div className="flex gap-1.5">
          <BranchPicker repo={repo.path} status={s} run={run} busy={act.isPending} />
          <SyncButton status={s} running={running as Sync | undefined} busy={act.isPending} run={(a) => run({ action: a })} />
        </div>
        <div className="flex items-start gap-1">
          <p aria-live="polite" className={cn('min-h-4 flex-1 px-1 text-2xs whitespace-pre-line', act.isError || status.isError ? 'text-error' : 'text-ink-3')}>
            {act.isError ? gitError(act.error) : status.isError ? gitError(status.error) : s ? fetchedLine(s) : ''}
          </p>
          <RefreshButton repo={repo.path} tab={tab} />
        </div>
        <Segmented
          value={tab}
          onChange={(v) => {
            setTab(v)
            localStorage.setItem(TAB_KEY, v)
          }}
          label="Git view"
          className="flex w-full [&>button]:flex-1"
          options={[
            { value: 'changes', label: 'Changes', icon: IconChanges, iconClass: 'text-diff-mod', badge: changes, badgeLabel: changes === 1 ? 'change' : 'changes' },
            { value: 'history', label: 'History', icon: IconHistory, iconClass: 'text-mode-edit' },
            { value: 'pulls', label: 'Pull requests', icon: IconPulls, iconClass: 'text-archive' },
            { value: 'actions', label: 'Actions', icon: IconActions, iconClass: 'text-running', ...runDot },
          ]}
        />
      </div>
      {tab === 'changes' ? (
        <ChangesTab repo={repo.path} status={s} provider={provider} />
      ) : tab === 'history' ? (
        <HistoryTab repo={repo.path} status={s} />
      ) : tab === 'pulls' ? (
        <PullsTab repo={repo.path} status={s} provider={provider} />
      ) : (
        <ActionsTab repo={repo.path} status={s} live={live} />
      )}
    </div>
  )
}

/** What each tab reads, by the third part of its query keys (`['git', repo, part, …]`). */
const REFRESH: Record<Tab, { parts: string[]; label: string }> = {
  changes: { parts: ['status', 'diff'], label: 'Refresh changes' },
  history: { parts: ['status', 'log', 'commit'], label: 'Refresh history' },
  pulls: { parts: ['pulls'], label: 'Refresh pull requests' },
  actions: { parts: ['runs', 'run', 'run-log'], label: 'Refresh runs' },
}

/**
 * Reloads what the open tab shows, without touching the remote (that is Fetch).
 * It turns only for a press, never for the background polls, and for at least
 * one turn so a fast reload still reads as done.
 */
function RefreshButton({ repo, tab }: { repo: string; tab: Tab }) {
  const qc = useQueryClient()
  const [pending, setPending] = useState(false)
  const { parts, label } = REFRESH[tab]
  const refresh = async () => {
    setPending(true)
    const reload = qc.invalidateQueries({ predicate: (q) => q.queryKey[1] === repo && parts.includes(String(q.queryKey[2])) })
    await Promise.allSettled([reload, new Promise((r) => setTimeout(r, 600))])
    setPending(false)
  }
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          onClick={refresh}
          disabled={pending}
          aria-label={label}
          aria-busy={pending}
          className="pressable -my-1 grid size-6 shrink-0 place-items-center rounded-md text-ink-3 transition-colors duration-150 hover:bg-paper-2 hover:text-ink disabled:hover:bg-transparent"
        >
          <motion.span
            className="grid"
            animate={pending ? { rotate: 360 } : { rotate: 0 }}
            transition={pending ? { repeat: Infinity, duration: 0.6, ease: 'linear' } : { duration: 0 }}
          >
            <IconRefresh className="size-3.5" />
          </motion.span>
        </button>
      </TooltipTrigger>
      <TooltipContent side="bottom">{label}</TooltipContent>
    </Tooltip>
  )
}

function fetchedLine(s: GitStatus) {
  if (s.remotes.length === 0) return 'No remote. Commits stay on this Mac.'
  return s.lastFetched ? `Fetched ${timeAgo(s.lastFetched)}` : 'Never fetched'
}

function RepoPicker({ repo, repos, onPick }: { repo: Repo; repos: Repo[]; onPick: (r: Repo) => void }) {
  const [open, setOpen] = useState(false)
  const trigger = 'squircle flex h-8 w-full items-center gap-2 rounded-md bg-paper-2 px-2.5 text-left text-xs'
  const face = (
    <>
      <IconFolderGit className="size-3.5 shrink-0 text-ink-3" />
      <span className="min-w-0 flex-1 truncate font-medium">{repo.name}</span>
    </>
  )
  // A session inside one repo has nothing to pick.
  if (repos.length < 2) return <div className={trigger}>{face}</div>
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={`Current repository ${repo.name}. Change`}
          className={cn(trigger, 'pressable transition-colors duration-150 hover:bg-paper-3 data-[state=open]:bg-paper-3')}
        >
          {face}
          <span className="shrink-0 text-2xs text-ink-3 tabular">{repos.length} repos</span>
          <IconDown className="size-3 shrink-0 text-ink-3" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="squircle w-(--radix-popover-trigger-width) min-w-64 animate-none! rounded-lg border-hairline bg-paper p-1 shadow-none">
        <Command className="bg-transparent">
          <CommandInput placeholder="Repository" className="h-8 text-xs" />
          <CommandList className="max-h-80">
            <CommandEmpty className="py-4 text-center text-xs text-ink-3">No repository matches.</CommandEmpty>
            {repos.map((r) => (
              <CommandItem
                key={r.path}
                value={r.name}
                onSelect={() => {
                  onPick(r)
                  setOpen(false)
                }}
                className={cn(
                  'gap-2 rounded-md px-2 py-1.5 text-xs data-[selected=true]:bg-paper-2 data-[selected=true]:text-ink',
                  r.path === repo.path && 'font-medium',
                )}
              >
                <IconFolderGit className="size-3.5 text-ink-3" />
                <span className="min-w-0 flex-1 truncate">{r.name}</span>
                {r.path === repo.path && <span className="text-2xs text-ink-3">current</span>}
              </CommandItem>
            ))}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  )
}

const ICON = { fetch: IconFetch, pull: IconPull, push: IconPush }

/** What one press should do now, the way GitHub Desktop decides it. */
function primary(s: GitStatus): { action: Sync; label: string; count?: string } {
  const remote = s.upstream?.split('/')[0] ?? (s.remotes.includes('origin') ? 'origin' : s.remotes[0])
  if (!s.upstream && !s.detached && !s.initial) return { action: 'push', label: 'Publish branch' }
  if (s.behind > 0) return { action: 'pull', label: `Pull ${remote}`, count: `↓${s.behind}` }
  if (s.ahead > 0) return { action: 'push', label: `Push ${remote}`, count: `↑${s.ahead}` }
  return { action: 'fetch', label: `Fetch ${remote}` }
}

function SyncButton({ status, running, busy, run }: { status?: GitStatus; running?: Sync; busy: boolean; run: (a: Sync) => void }) {
  const usable = !!status && status.remotes.length > 0
  const p = usable ? primary(status) : { action: 'fetch' as const, label: status ? 'No remote' : 'Fetch' }
  const shown = running && running in ICON ? running : p.action
  const Icon = ICON[shown]
  const spinning = !!running && running in ICON
  // Commits waiting to go up (or a branch to publish): the button turns blue, the one interactive hue.
  const ready = usable && shown === 'push'

  return (
    <div
      className={cn(
        'squircle flex h-8 shrink-0 overflow-hidden rounded-md text-xs transition-colors duration-200 ease-out',
        ready ? 'bg-link text-paper' : 'bg-paper-2',
      )}
    >
      <button
        type="button"
        disabled={!usable || busy}
        onClick={() => run(p.action)}
        className={cn(
          'pressable flex items-center gap-1.5 pr-2 pl-2.5 font-medium transition-colors duration-150 disabled:opacity-60 disabled:hover:bg-transparent',
          ready ? 'hover:bg-ink/10' : 'hover:bg-paper-3',
        )}
      >
        <motion.span
          className="grid"
          animate={spinning && shown === 'fetch' ? { rotate: 360 } : { rotate: 0 }}
          transition={spinning && shown === 'fetch' ? { repeat: Infinity, duration: 0.8, ease: 'linear' } : { duration: 0 }}
        >
          <Icon className={cn('size-3.5', ready ? 'text-paper' : 'text-ink-3', spinning && shown !== 'fetch' && 'animate-pulse')} />
        </motion.span>
        <span className="max-w-32 truncate">{spinning ? `${{ fetch: 'Fetching', pull: 'Pulling', push: 'Pushing' }[shown]}…` : p.label}</span>
        {!spinning && p.count && <span className={cn('text-2xs tabular', ready ? 'text-paper/80' : 'text-ink-3')}>{p.count}</span>}
      </button>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            disabled={!usable || busy}
            aria-label="More sync actions"
            className={cn(
              'pressable grid w-6 place-items-center border-l transition-colors duration-150 disabled:opacity-60 disabled:hover:bg-transparent',
              ready
                ? 'border-paper/25 text-paper/80 hover:bg-ink/10 hover:text-paper data-[state=open]:bg-ink/10'
                : 'border-hairline text-ink-3 hover:bg-paper-3 hover:text-ink data-[state=open]:bg-paper-3',
            )}
          >
            <IconDown className="size-3" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="end"
          className="squircle min-w-44 rounded-lg border-hairline bg-paper p-1 shadow-none duration-150 ease-out data-[state=closed]:duration-100"
        >
          {(['fetch', 'pull', 'push'] as const).map((a) => {
            const I = ICON[a]
            return (
              <DropdownMenuItem key={a} onSelect={() => run(a)} className="gap-2 rounded-md py-1.5 text-xs focus:bg-paper-2">
                <I className="size-3.5 text-ink-3" />
                <span className="flex-1">{{ fetch: 'Fetch', pull: 'Pull', push: status?.upstream ? 'Push' : 'Publish branch' }[a]}</span>
                {a === 'pull' && !!status?.behind && <span className="text-2xs text-ink-3 tabular">↓{status.behind}</span>}
                {a === 'push' && !!status?.ahead && <span className="text-2xs text-ink-3 tabular">↑{status.ahead}</span>}
              </DropdownMenuItem>
            )
          })}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}
