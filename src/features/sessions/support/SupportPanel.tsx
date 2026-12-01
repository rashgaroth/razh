import { lazy, Suspense, useMemo } from 'react'
import IconCollapse from '~icons/solar/panel-right-close-bold-duotone'
import { sessionOutputs } from '@/lib/outputs'
import { fileTouches, latestThinking } from '@/lib/support'
import type { Block, HistoryMessage, SessionRow } from '@/lib/types'
import { cn } from '@/lib/utils'
import type { Timeline } from '../useSessionTimeline'
import { ArtifactsBox } from './ArtifactsBox'
import { OutputBox } from './OutputBox'
import { ShellBox } from './ShellBox'
import { ThinkingBox } from './ThinkingBox'
import { useSessionContext } from './useSessionContext'

type ToolUse = Extract<Block, { type: 'tool_use' }>

// The diff renderer loads only when a session has code changes to show.
const ActivityBox = lazy(() => import('./ActivityBox'))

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

  const shellList = context.data?.shells ?? []
  const pending = sessionLive ? pendingCommands(all, new Set(results.keys())) : []
  const showShell = pending.length > 0 || shellList.some((s) => s.status === 'running') || (sessionLive && shellList.length > 0)
  const artifacts = context.data?.artifacts ?? []
  const thinking = latestThinking(all)
  const touches = fileTouches(all, results)
  const outputs = useMemo(() => sessionOutputs(all, session?.cwd), [all, session?.cwd])
  const empty = !showShell && outputs.length === 0 && artifacts.length === 0 && !thinking && touches.length === 0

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
        <h2 className="flex-1 text-xs font-medium text-ink-2">Context</h2>
        <button
          type="button"
          onClick={onCollapse}
          aria-label="Hide context panel"
          className="pressable grid size-7 place-items-center rounded-md text-ink-3 transition-colors duration-150 hover:bg-paper-2 hover:text-ink"
        >
          <IconCollapse className="size-4" />
        </button>
      </header>
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3">
        {!session || empty ? (
          <p className="px-1 py-2 text-xs text-ink-3">Shells, output, artifacts, thinking and code changes show up here as the session works.</p>
        ) : (
          <>
            {showShell && <ShellBox shells={shellList} pending={pending} />}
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
    </aside>
  )
}
