import { AnimatePresence } from 'motion/react'
import { useMemo, useState, type ReactNode } from 'react'
import { DocumentChip, ImageChip } from '@/features/sessions/chat/ImageChips'
import { ErrorCard } from '@/features/sessions/chat/ErrorCard'
import { SessionComposer } from '@/features/sessions/chat/SessionComposer'
import { Markdown } from '@/features/sessions/blocks/Markdown'
import { ApprovalCard } from '@/features/sessions/prompts/ApprovalCard'
import { QuestionCard } from '@/features/sessions/prompts/QuestionCard'
import { useSessionTimeline } from '@/features/sessions/useSessionTimeline'
import type { SessionRow } from '@/lib/types'
import { cn } from '@/lib/utils'
import { AgentAvatar } from '../agents/AgentAvatar'
import { AvatarPicker } from '../agents/AvatarPicker'
import type { Agent, WorkspaceDetail } from '../model'
import { chatLines, UPDATE_STATUS, type Line } from './lines'

/** Lines drawn at first; older ones come with "Show earlier". */
const PAGE = 200

/** A task state's dot on an update line. */
const DOT: Record<string, string> = { review: 'bg-ink-3', failed: 'bg-error', waiting: 'bg-waiting' }

/** The agent's name and picture above a chat: the picture changes from here, the line under the name says what it is doing. */
export function MessengerHeader({ agent, status }: { agent: Agent; status: string }) {
  return (
    <header className="flex h-16 shrink-0 items-center gap-3 border-b border-hairline px-6 @max-md/chat:px-4">
      <AvatarPicker agent={agent} size="md" />
      <div className="min-w-0">
        <h2 className="truncate text-sm font-semibold">{agent.name}</h2>
        <p className="truncate text-2xs text-ink-3" aria-live="polite">
          {status}
        </p>
      </div>
    </header>
  )
}

/** Three dots that breathe while the agent is writing; still under reduced motion. */
function Typing() {
  return (
    <span role="status" aria-label="Typing" className="flex h-5 items-center gap-1">
      {[0, 160, 320].map((delay) => (
        <span key={delay} className="size-1.5 animate-pulse rounded-full bg-ink-3 motion-reduce:animate-none" style={{ animationDelay: `${delay}ms` }} />
      ))}
    </span>
  )
}

/** One agent bubble, with its picture beside the first of a run and room for it beside the rest. */
function AgentBubble({ agent, first, children }: { agent: Agent; first: boolean; children: ReactNode }) {
  return (
    <div className={cn('flex items-end gap-2', first ? 'mt-4' : 'mt-1')}>
      {first ? <AgentAvatar agent={agent} size="sm" className="mb-0.5" /> : <span className="w-7 shrink-0" aria-hidden />}
      <div className="flex max-w-[min(68ch,85%)] min-w-0 flex-col items-start gap-1">
        {first && <span className="px-1 text-2xs font-medium text-ink-3">{agent.name}</span>}
        {children}
      </div>
    </div>
  )
}

function LineRow({ line, agent, enter }: { line: Line; agent: Agent; enter: boolean }) {
  // Only lines that arrive while the chat is open rise in; the history appears as it is.
  const rise = enter && 'transition-[opacity,transform] duration-160 ease-out starting:translate-y-1 starting:opacity-0 motion-reduce:transition-none'
  if (line.kind === 'update')
    return (
      <p className={cn('my-4 flex items-center justify-center gap-1.5 px-6 text-center text-2xs text-ink-3', rise)}>
        <span className={cn('size-1.5 shrink-0 rounded-full', DOT[line.status] ?? 'bg-ink-3')} aria-hidden />
        <span className="min-w-0">
          {line.agent}&apos;s task <span className="text-ink-2">{line.title}</span> {UPDATE_STATUS[line.status] ?? line.status}
        </span>
      </p>
    )
  if (line.kind === 'me')
    return (
      <div className={cn('mt-4 flex flex-col items-end gap-1', rise)}>
        {line.images.map((img) => (
          <div key={img.id ?? img.url ?? img.name} className="w-64 max-w-[85%]">
            <ImageChip image={img} photo />
          </div>
        ))}
        {line.documents.length > 0 && (
          <div className="flex flex-wrap justify-end gap-1.5">
            {line.documents.map((d, i) => (
              <DocumentChip key={i} title={d.title} text={d.text} />
            ))}
          </div>
        )}
        {line.text && (
          <div className="squircle max-w-[min(68ch,85%)] rounded-lg bg-ink px-3.5 py-2 text-sm whitespace-pre-wrap break-words text-paper">{line.text}</div>
        )}
      </div>
    )
  return (
    <div className={cn(rise)}>
      <AgentBubble agent={agent} first={line.first}>
        {line.images.map((img) => (
          <div key={img.id ?? img.url ?? img.name} className="w-72 max-w-full">
            <ImageChip image={img} photo />
          </div>
        ))}
        {line.text && (
          <div className="squircle max-w-full min-w-0 rounded-lg bg-paper-2 px-3.5 py-2 text-sm">
            <Markdown text={line.text} />
          </div>
        )}
      </AgentBubble>
    </div>
  )
}

/**
 * An agent's direct chat as a messenger: Dwi's messages on the right, the
 * agent's on the left, a quiet line for each task update, the images it
 * shares, and nothing of the tools it runs. The composer is the app's own, so
 * skills, the permission mode, model and effort work as in any session.
 */
export function MessengerView({ row, agent, ws }: { row: SessionRow; agent: Agent; ws: WorkspaceDetail }) {
  const timeline = useSessionTimeline(row)
  const { live, all, history, provider } = timeline
  const lines = useMemo(() => chatLines(all), [all])
  const [shown, setShown] = useState(PAGE)
  const busy = live.status === 'running' || live.status === 'waiting'
  const liveElsewhere = row.livePid !== undefined && !busy
  const lastModel = all.findLast((m) => m.type === 'assistant' && m.model && m.model !== '<synthetic>')?.model
  const lastAsk = lines.findLast((l): l is Extract<Line, { kind: 'me' }> => l.kind === 'me')?.text ?? 'Continue.'

  // Lines there when the history loaded draw as they are; later ones rise in.
  const [settled, setSettled] = useState<Set<string>>()
  if (!settled && history.isSuccess) setSettled(new Set(lines.map((l) => l.id)))

  const team = ws.items.filter((i) => i.requestedBy === row.sessionId && (i.status === 'queued' || i.status === 'running' || i.status === 'waiting')).length
  const status =
    live.approvals.length > 0
      ? 'Waiting for you'
      : live.status === 'running'
        ? 'Typing…'
        : team > 0
          ? `The team is on ${team} task${team === 1 ? '' : 's'}`
          : agent.role || 'Online'

  const visible = lines.slice(-shown)
  const draftFirst = lines[lines.length - 1]?.kind !== 'agent'

  return (
    <div className="@container/chat flex h-full min-h-0 flex-col">
      <MessengerHeader agent={agent} status={status} />

      {/* Reversed, so the chat opens at its newest line and stays there as lines arrive, unless Dwi scrolled up. */}
      <div className="flex min-h-0 flex-1 flex-col-reverse overflow-y-auto">
        <div className="mx-auto w-full max-w-[90ch] px-6 pt-2 pb-6 @max-md/chat:px-4">
          {lines.length > shown && (
            <div className="flex justify-center py-2">
              <button
                type="button"
                onClick={() => setShown((n) => n + PAGE)}
                className="squircle pressable rounded-md px-2.5 py-1 text-2xs text-ink-3 transition-colors duration-150 hover:bg-paper-2 hover:text-ink"
              >
                Show earlier
              </button>
            </div>
          )}
          {history.isSuccess && lines.length === 0 && !busy && (
            <p className="py-10 text-center text-xs text-ink-3">Nothing here yet. Tell {agent.name} what you need.</p>
          )}
          {visible.map((line) => (
            <LineRow key={line.id} line={line} agent={agent} enter={!!settled && !settled.has(line.id)} />
          ))}
          {live.draft ? (
            <AgentBubble agent={agent} first={draftFirst}>
              <div className="squircle max-w-full min-w-0 rounded-lg bg-paper-2 px-3.5 py-2 text-sm">
                <Markdown text={live.draft} streaming />
              </div>
            </AgentBubble>
          ) : (
            live.status === 'running' && (
              <AgentBubble agent={agent} first={draftFirst}>
                <div className="squircle rounded-lg bg-paper-2 px-3.5 py-2">
                  <Typing />
                </div>
              </AgentBubble>
            )
          )}
          {live.status === 'error' && live.error && (
            <div className="mt-4">
              <ErrorCard
                text={live.error}
                code={live.errorCode}
                provider={provider}
                prompt={lastAsk}
                disabled={liveElsewhere}
                onRetry={() => live.send(lastAsk, {})}
              />
            </div>
          )}
        </div>
      </div>

      {/* An approval or a question waits here, above the composer, so it never scrolls away. */}
      <div className="max-h-[50vh] shrink-0 overflow-y-auto px-6">
        <div className="mx-auto max-w-[80ch] space-y-2 pt-2 empty:pt-0">
          <AnimatePresence>
            {live.approvals.map((a, i) =>
              a.questions ? (
                <QuestionCard
                  key={a.id}
                  approval={a}
                  focused={i === 0}
                  onAnswer={(answers) => live.decide(a.id, answers ? 'allow' : 'deny', undefined, answers)}
                />
              ) : (
                <ApprovalCard key={a.id} approval={a} focused={i === 0} onDecide={(d, m) => live.decide(a.id, d, m)} />
              ),
            )}
          </AnimatePresence>
        </div>
      </div>

      <SessionComposer session={row} timeline={timeline} liveElsewhere={liveElsewhere} canCompact={lines.length > 0} lastModel={lastModel} agent={agent.name} />
    </div>
  )
}
