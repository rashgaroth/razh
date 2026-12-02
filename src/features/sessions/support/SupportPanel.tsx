import { useQueries, useQuery } from '@tanstack/react-query'
import { lazy, Suspense, useMemo, useState } from 'react'
import IconSession from '~icons/solar/chat-round-dots-bold-duotone'
import IconCollapse from '~icons/solar/panel-right-close-bold-duotone'
import IconGit from '~icons/solar/git-branch-bold-duotone'
import { Segmented } from '@/components/Segmented'
import { sessionOutputs } from '@/lib/outputs'
import { useTrashed } from '@/stores/trashed'
import { fileTouches, latestPlan, latestThinking, loadedSkills } from '@/lib/support'
import { api } from '@/lib/api'
import type { Block, HistoryMessage, SessionRow } from '@/lib/types'
import { cn } from '@/lib/utils'
import type { Timeline } from '../useSessionTimeline'
import { ArtifactsBox } from './ArtifactsBox'
import { fileInfoQuery } from '../media/shared'
import { OutputBox } from './OutputBox'
import { PlanBox } from './PlanBox'
import { useRepo, useStatus } from './git/model'
import { SkillsBox } from './SkillsBox'
import { ShellBox } from './ShellBox'
import { ThinkingBox } from './ThinkingBox'
import { useSessionContext } from './useSessionContext'

type ToolUse = Extract<Block, { type: 'tool_use' }>

// The diff renderer loads only when a session has code changes to show.
const ActivityBox = lazy(() => import('./ActivityBox'))
const GitPanel = lazy(() => import('./git/GitPanel'))

type Tab = 'session' | 'git'
const TAB_KEY = 'razh:context-tab'

const isPrompt = (m: HistoryMessage) => m.type === 'user' && m.content.some((b) => b.type === 'text' && b.text.trim())

/** Foreground commands of the current turn that have no result yet. */
function pendingCommands(messages: HistoryMessage[], answered: Set<string>): ToolUse[] {
  const out: ToolUse[] = []
  for (let i = messages.length - 1; i >= 0 && !isPrompt(messages[i]); i--) {
    for (const b of messages[i].content) {
      if (b.type === 'tool_use' && b.name === 'Bash' && !b.input.run_in_background && !answered.has(b.id)) out.unshift(b)
    }
  }
  return out
}

/**
 * The right-hand column: what surrounds the conversation. Shells the agent
 * runs, media it made, artifacts it published, its latest thinking, and the
 * files it changed.
 * Each box appears only when it has something to show.
 */
export function SupportPanel({
  session,
  timeline,
  open,
  onCollapse,
}: {
  session?: SessionRow
  timeline: Timeline
  open: boolean
  onCollapse: () => void
}) {
  const { all, results, live } = timeline
  const sessionLive = live.status === 'running' || live.status === 'waiting' || session?.livePid !== undefined

  const context = useSessionContext(session, sessionLive)
  // The Git segment carries the repo's changed-file count; polled slowly here, fast while the Git tab is open.
  const { repo } = useRepo(session?.cwd)
  const changes = useStatus(repo?.path, open && 10_000).data?.files.length ?? 0
  const [tab, setTab] = useState<Tab>(() => (localStorage.getItem(TAB_KEY) === 'git' ? 'git' : 'session'))

  const shellList = context.data?.shells ?? []
  const pending = sessionLive ? pendingCommands(all, new Set(results.keys())) : []
  const showShell = pending.length > 0 || shellList.some((s) => s.status === 'running') || (sessionLive && shellList.length > 0)
  const artifacts = context.data?.artifacts ?? []
  const thinking = latestThinking(all)
  const plan = useMemo(() => latestPlan(all, results), [all, results])
  // Typed slash commands count as skills unless the CLI lists them as built-in (shares the composer's cache).
  const commands = useQuery({
    queryKey: ['commands', session?.cwd],
    queryFn: () => api<{ name: string; builtin?: boolean }[]>(`/api/commands?sessionId=${session?.sessionId}&cwd=${encodeURIComponent(session!.cwd!)}`),
    enabled: session?.provider === 'claude' && !!session.cwd,
    staleTime: 5 * 60_000,
  })
  const skills = useMemo(() => {
    const custom = new Set((commands.data ?? []).filter((c) => !c.builtin).map((c) => c.name))
    return loadedSkills(all, (name) => custom.has(name))
  }, [all, commands.data])
  const touches = fileTouches(all, results)
  // Files moved to the Trash from the Output box leave it for good.
  const trashed = useTrashed((s) => s.paths)
  // Files already in the Trash are deleted as far as this list goes.
  const mentioned = useMemo(
    () => sessionOutputs(all, session?.cwd).filter((o) => !trashed[o.path] && !/(^|\/)\.Trash\//.test(o.path)),
    [all, session?.cwd, trashed],
  )
  // Only files that open: a local one shows once it is known to exist, so a gone file never lists as Missing.
  const infos = useQueries({ queries: mentioned.map(fileInfoQuery) })
  const outputs = mentioned.filter((o, i) => o.remote || infos[i].data?.exists === true)
  const empty = !showShell && !plan && skills.length === 0 && outputs.length === 0 && artifacts.length === 0 && !thinking && touches.length === 0

  return (
    <aside
      aria-label="Session context"
      // Fixed width while the column opens or closes, so the content slides in instead of reflowing.
      className={cn(
        'flex h-full min-w-[300px] flex-col transition-[opacity,transform] duration-300 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none',
        open ? 'translate-x-0 opacity-100' : 'translate-x-3 opacity-0',
      )}
    >
      <header className="flex h-16 shrink-0 items-center gap-2 border-b border-hairline px-4">
        <Segmented
          value={tab}
          onChange={(v) => {
            setTab(v)
            localStorage.setItem(TAB_KEY, v)
          }}
          label="Context view"
          options={[
            { value: 'session', label: 'Session', icon: IconSession, iconClass: 'text-unread' },
            { value: 'git', label: 'Git', icon: IconGit, iconClass: 'text-plan', badge: changes, badgeLabel: changes === 1 ? 'change' : 'changes' },
          ]}
        />
        <span className="flex-1" />
        <button
          type="button"
          onClick={onCollapse}
          aria-label="Hide context panel"
          className="pressable grid size-7 place-items-center rounded-md text-ink-3 transition-colors duration-150 hover:bg-paper-2 hover:text-ink"
        >
          <IconCollapse className="size-4" />
        </button>
      </header>
      {tab === 'git' ? (
        <Suspense fallback={<div className="flex-1" />}>
          <GitPanel key={session?.cwd} cwd={session?.cwd} live={open} provider={session?.provider ?? 'claude'} />
        </Suspense>
      ) : (
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3">
          {!session || empty ? (
            <p className="px-1 py-2 text-xs text-ink-3">Shells, plans, skills, output, artifacts, thinking and code changes show up here as the session works.</p>
          ) : (
            <>
              {showShell && <ShellBox shells={shellList} pending={pending} />}
              {plan && <PlanBox plan={plan} />}
              {skills.length > 0 && <SkillsBox skills={skills} />}
              {outputs.length > 0 && <OutputBox outputs={outputs} cwd={session.cwd} />}
              {artifacts.length > 0 && <ArtifactsBox artifacts={artifacts} />}
              {thinking && <ThinkingBox thinking={thinking} fallbackModel={session.model} />}
              {touches.length > 0 && (
                <Suspense fallback={<div className="squircle h-24 rounded-lg border border-hairline" />}>
                  <ActivityBox touches={touches} results={results} cwd={session.cwd} />
                </Suspense>
              )}
            </>
          )}
        </div>
      )}
    </aside>
  )
}
