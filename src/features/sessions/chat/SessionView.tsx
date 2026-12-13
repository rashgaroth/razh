import { useQueryClient } from '@tanstack/react-query'
import { api } from '@/lib/api'
import { useVirtualizer } from '@tanstack/react-virtual'
import { AnimatePresence, motion } from 'motion/react'
import { use, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import IconDown from '~icons/solar/alt-arrow-down-bold-duotone'
import IconUp from '~icons/solar/alt-arrow-up-bold-duotone'
import IconChat from '~icons/solar/chat-round-dots-bold-duotone'
import IconPen from '~icons/solar/pen-new-round-bold-duotone'
import { shortPath, timeAgo } from '@/lib/format'
import type { Block, HistoryMessage, SessionRow } from '@/lib/types'
import { cliText } from './cliText'
import { outputsIn } from '../media/outputs'
import { OutputStrip } from '../media/MediaCard'
import { SessionCwd } from '../media/shared'
import { cn } from '@/lib/utils'
import { ApprovalCard } from '../prompts/ApprovalCard'
import { ErrorCard } from './ErrorCard'
import { pickFor } from '../composer/pick'
import { agentError, retryPrompt, syntheticError } from './agentError'
import { PlanCard } from '../prompts/PlanCard'
import { QuestionCard } from '../prompts/QuestionCard'
import { CompactSummary } from './CompactSummary'
import { useContextFill } from './contextFill'
import { Compacting } from './Compacting'
import { ContextWarning } from './ContextWarning'
import { FindBar } from './FindBar'
import type { ContextWindow } from '../support/useSessionContext'
import { QuestionRecord } from '../prompts/QuestionRecord'
import { ToolGroup } from '../blocks/ToolGroup'
import { Working } from './Working'
import { SkillGroup } from '../blocks/SkillGroup'
import { Composer } from '../composer/Composer'
import { Markdown } from '../blocks/Markdown'
import { DocumentChip, ImageChip, ImageChips, type ChatImage } from './ImageChips'
import { EmptyState } from '@/components/EmptyState'
import { ProviderIcon } from '@/components/ProviderIcon'
import { RemoteControl } from './RemoteControl'
import { SessionTitle } from './SessionTitle'
import { StatusDot } from '../list/SessionList'
import { FolderTagPicker } from '../list/FolderTag'
import { tagOf, useFolderTags } from '../list/folderTags'
import { SessionCost } from '@/features/analytics/SessionCost'
import { addPending, getPending, takeNewSession, takePrompt } from '../new/pending'
import type { Timeline } from '../useSessionTimeline'

const ease = [0.23, 1, 0.32, 1] as const
/** The chat scroller's top padding (`py-3`), where the message rows begin. */
const LIST_TOP = 12

type ToolResult = Extract<Block, { type: 'tool_result' }>

/** A block the UI actually draws; tool results render inside their tool row. */
function renders(b: Block) {
  if (b.type === 'text') return b.text.trim() !== ''
  if (b.type === 'thinking') return b.thinking.trim() !== ''
  return b.type !== 'tool_result'
}

/** Drops CLI context meant for the model from user turns, keeping the parts a human reads. */
function userBlock(b: Block): Block | null {
  if (b.type !== 'text') return b
  const parsed = cliText(b.text)
  if (!parsed) return null
  return parsed.kind === 'text' ? { ...b, text: parsed.text } : b
}

type ToolUse = Extract<Block, { type: 'tool_use' }>
const isSkill = (b: Block) => b.type === 'tool_use' && b.name === 'Skill'

/**
 * A message's images, matched in order to the CLI's "[Image #N]" markers in its
 * text. Marked images draw where the marker is; the rest go in a row below.
 */
function imagesOf(content: Block[]) {
  const text = content.map((b) => (b.type === 'text' ? b.text : '')).join('\n')
  const marks = [...text.matchAll(/\[Image #(\d+)\]/g)].map((m) => m[1])
  const inline = new Map<string, ChatImage>()
  const rest: ChatImage[] = []
  content
    .filter((b): b is Extract<Block, { type: 'image' }> => b.type === 'image')
    .forEach((b, i) => {
      if (marks[i] && !inline.has(marks[i])) inline.set(marks[i], { id: b.id, url: b.url, name: `Image #${marks[i]}` })
      else rest.push({ id: b.id, url: b.url, name: `Image ${i + 1}` })
    })
  return { inline, rest }
}
/** Tool calls that join a ToolGroup; skills and questions have their own drawings. */
const isPlainTool = (b: Block): b is ToolUse => b.type === 'tool_use' && b.name !== 'Skill' && b.name !== 'AskUserQuestion'
const onlyTools = (m: HistoryMessage) => m.type === 'assistant' && m.content.length > 0 && m.content.every((b) => b.type === 'tool_use')

function visibleMessages(messages: HistoryMessage[]) {
  const out: HistoryMessage[] = []
  for (const m of messages) {
    if (m.type === 'system') continue
    const content = (m.type === 'user' ? m.content.map(userBlock).filter((b): b is Block => b !== null) : m.content).filter(renders)
    if (content.length === 0) continue
    const next = { ...m, content }
    // Tool calls made back to back arrive as separate turns; they read better as one line.
    const prev = out[out.length - 1]
    if (prev && onlyTools(prev) && onlyTools(next)) out[out.length - 1] = { ...prev, content: [...prev.content, ...next.content] }
    else out.push(next)
  }
  return out
}

function Thinking({ text }: { text: string }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="my-1 text-2xs text-ink-3">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="pressable inline-flex items-center gap-1 rounded-sm hover:text-ink"
      >
        Thinking
        <IconDown className={cn('size-3 transition-transform duration-200 ease-out', open && 'rotate-180')} />
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.p
            initial={{ opacity: 0, filter: 'blur(2px)' }}
            animate={{ opacity: 1, filter: 'blur(0px)' }}
            exit={{ opacity: 0, transition: { duration: 0.1 } }}
            transition={{ duration: 0.2, ease }}
            className="mt-1 whitespace-pre-wrap"
          >
            {text}
          </motion.p>
        )}
      </AnimatePresence>
    </div>
  )
}

/** Lines the CLI writes into the transcript itself, such as "[Request interrupted by user]". */
const SYSTEM_NOTE = /^\[[^\]]{3,80}\]$/

/** The text of a prompt the user typed, or undefined for commands, notes and summaries. */
function promptText(m: HistoryMessage) {
  if (m.type !== 'user') return
  const raw = m.content.find((b) => b.type === 'text')?.text
  const cli = raw ? cliText(raw) : null
  if (cli?.kind !== 'text' || SYSTEM_NOTE.test(cli.text) || /^This session is being continued from a previous conversation/.test(cli.text)) return
  return cli.text
}

/** Media the assistant names in this message, shown under its text. */
function MessageOutputs({ message }: { message: HistoryMessage }) {
  const cwd = use(SessionCwd)
  const outputs = useMemo(
    () => outputsIn(message.content.map((b) => (b.type === 'text' ? b.text : '')).join('\n'), cwd),
    [message.content, cwd],
  )
  return <OutputStrip outputs={outputs} />
}

function Message({ message, results, flash }: { message: HistoryMessage; results: Map<string, ToolResult>; /** Just jumped to: the bubble lights up briefly. */ flash?: boolean }) {
  const failure = syntheticError(message)
  // A past failure is history: one quiet line. The latest one is an ErrorCard below the list.
  if (failure)
    return (
      <p className="flex items-baseline justify-center gap-1.5 px-6 py-1 text-center text-2xs text-ink-3">
        <span className="size-1.5 shrink-0 translate-y-[-1px] rounded-full bg-error/70" aria-hidden />
        <span className="min-w-0 truncate">{agentError(failure).detail}</span>
      </p>
    )
  const mine = message.type === 'user'
  const only = message.content.length === 1 ? message.content[0] : undefined
  if (mine && only?.type === 'text') {
    if (SYSTEM_NOTE.test(only.text.trim())) return <p className="px-6 py-1 text-center text-2xs text-ink-3">{only.text.trim().slice(1, -1)}</p>
    if (/^This session is being continued from a previous conversation/.test(only.text))
      return (
        <div className="px-6 py-2">
          <CompactSummary text={only.text} />
        </div>
      )
    const cli = cliText(only.text)
    if (cli?.kind === 'note') return <p className="px-6 py-1 text-center text-2xs text-ink-3">{cli.text}</p>
    if (cli?.kind === 'command')
      return (
        <div className="flex justify-end px-6 pt-2 pb-0.5">
          <span className="inline-flex max-w-[72ch] items-baseline gap-1.5 rounded-md bg-paper-2 px-2 py-1 font-mono text-2xs">
            <span className="font-medium text-ink">{cli.name}</span>
            {cli.args && <span className="truncate text-ink-3">{cli.args}</span>}
          </span>
        </div>
      )
    if (cli?.kind === 'output')
      return (
        <div className="flex justify-end px-6 pb-2">
          <pre className={cn('max-h-48 max-w-[72ch] overflow-auto font-mono text-2xs whitespace-pre-wrap', cli.error ? 'text-error' : 'text-ink-3')}>
            {cli.text}
          </pre>
        </div>
      )
  }
  const toolsOnly = message.content.every((b) => b.type === 'tool_use')
  const images = imagesOf(message.content)
  return (
    <div className={cn('flex px-6', toolsOnly ? 'py-0' : 'py-2', mine && 'justify-end')}>
      <div
        className={cn(
          'min-w-0',
          mine ? 'max-w-[72ch] rounded-lg bg-paper-2 px-3 py-2 transition-colors duration-700 ease-out' : 'w-full max-w-[80ch]',
          mine && flash && 'bg-paper-3 duration-150',
        )}
      >
        {message.content.map((block, i) => {
          if (block.type === 'text' && block.text.trim())
            return mine ? (
              <Markdown
                key={i}
                text={block.text}
                human
                inlineImage={(n) => {
                  const image = images.inline.get(n)
                  return image && <ImageChip inline image={image} />
                }}
                className="md-bubble"
              />
            ) : (
              <Markdown key={i} text={block.text} />
            )
          if (block.type === 'thinking' && block.thinking) return <Thinking key={i} text={block.thinking} />
          if (block.type === 'tool_use' && block.name === 'Skill') {
            // A run of skills draws once, from its first block.
            if (i > 0 && isSkill(message.content[i - 1])) return null
            const run: ToolUse[] = []
            for (let j = i; j < message.content.length; j++) {
              const b = message.content[j]
              if (b.type !== 'tool_use' || b.name !== 'Skill') break
              run.push(b)
            }
            return <SkillGroup key={i} blocks={run} results={results} />
          }
          if (block.type === 'tool_use' && block.name === 'AskUserQuestion')
            return <QuestionRecord key={i} input={block.input} result={results.get(block.id)} agent="Claude" />
          if (isPlainTool(block)) {
            // A run of plain tool calls draws once, from its first block.
            if (i > 0 && isPlainTool(message.content[i - 1])) return null
            const run: ToolUse[] = []
            for (let j = i; j < message.content.length && isPlainTool(message.content[j]); j++) run.push(message.content[j] as ToolUse)
            return <ToolGroup key={i} blocks={run} results={results} />
          }
          if (block.type === 'image') {
            // Every image in the message draws once, as a row of chips, at the first one.
            if (message.content.findIndex((b) => b.type === 'image') !== i || images.rest.length === 0) return null
            return <ImageChips key={i} images={images.rest} />
          }
          if (block.type === 'document')
            return (
              <div key={i} className="pt-1.5 first:pt-0">
                <DocumentChip title={block.title} text={block.text} />
              </div>
            )
          return null
        })}
        {!mine && <MessageOutputs message={message} />}
      </div>
    </div>
  )
}

const STATUS_LABEL = { running: 'Working', waiting: 'Needs you', error: 'Failed', idle: '' } as const

export function SessionView({
  session,
  timeline,
  meter,
  contextWindow,
  headerEnd,
  onOpenSession,
  agent,
}: {
  session?: SessionRow
  timeline: Timeline
  /** The context ring, read next to the cost in the header's readout capsule. */
  meter?: ReactNode
  /** How full the context window is; past 60% a warning floats above the composer. */
  contextWindow?: ContextWindow
  headerEnd?: ReactNode
  onOpenSession?: (sessionId: string) => void
  /** The workspace agent this session belongs to, by name; its composer keeps the agent's mode. */
  agent?: string
}) {
  // When the list (and so `session`) was last fetched: the clock the status dot judges freshness by.
  const queryClient = useQueryClient()
  const listedAt = queryClient.getQueryState(['sessions'])?.dataUpdatedAt
  const scrollRef = useRef<HTMLDivElement>(null)
  const stick = useRef(true)
  const [atBottom, setAtBottom] = useState(true)
  const { provider, live, history, all, results } = timeline
  const rows = useMemo(() => visibleMessages(all), [all])
  const busy = live.status === 'running' || live.status === 'waiting'
  const fill = useContextFill(session?.sessionId, contextWindow)
  // The folder's color tag tints the header, so a chat says which project it belongs to at a glance.
  const tag = tagOf(useFolderTags().colorOf(session?.cwd))
  // The turn's failure, when nothing has happened since: Claude's API error reply ends the list,
  // or the run itself stopped (a crashed Claude run, a failed Codex turn).
  const lastError = !busy && rows.length > 0 ? syntheticError(rows[rows.length - 1]) : undefined
  const listed = lastError ? rows.slice(0, -1) : rows
  const failure = lastError ?? (live.status === 'error' ? live.error : undefined)
  const retry = useMemo(() => retryPrompt(rows, lastError ? rows.length - 1 : rows.length), [rows, lastError])
  // What the composer's model picker shows until a model is picked: Claude's last reply, Codex's thread model.
  const lastModel = provider === 'codex' ? session?.model : all.findLast((m) => m.type === 'assistant' && m.model && m.model !== '<synthetic>')?.model

  const virtualizer = useVirtualizer({
    count: listed.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => 64,
    overscan: 8,
    getItemKey: (i) => listed[i].uuid,
  })
  const totalSize = virtualizer.getTotalSize()

  // The latest prompt, pinned over the top of the chat while it is out of view, so the context is one glance away.
  const promptAt = useMemo(() => listed.findLastIndex((m) => promptText(m) !== undefined), [listed])
  const [pin, setPin] = useState<'above' | 'below' | null>(null)
  const [flashId, setFlashId] = useState<string>()
  function placePin(el: HTMLElement) {
    const item = promptAt >= 0 ? virtualizer.measurementsCache[promptAt] : undefined
    // Rows start below the scroller's 12px top padding; "above" once the bubble is mostly behind the pin.
    const top = el.scrollTop - LIST_TOP
    setPin(!item ? null : item.end < top + 24 ? 'above' : item.start > top + el.clientHeight ? 'below' : null)
  }
  function jumpToPrompt() {
    if (promptAt < 0) return
    stick.current = false
    virtualizer.scrollToIndex(promptAt, { align: 'start', behavior: 'smooth' })
    const id = listed[promptAt].uuid
    setFlashId(id)
    setTimeout(() => setFlashId((v) => (v === id ? undefined : v)), 900)
  }

  // A session created on the New session page sends its first prompt from here,
  // so this view is subscribed before the first event streams in.
  const { send } = live
  useEffect(() => {
    if (!session) return
    const first = takePrompt(session.sessionId)
    // Codex threads already exist (created with their options); Claude sessions are created by this first send.
    if (first)
      send(first.prompt, {
        attachments: first.attachments,
        // The run starts in the picked mode and this message switches it to plan, so the server keeps the mode to return to.
        permissionMode: first.plan ? 'plan' : undefined,
        newSession:
          first.provider === 'claude'
            ? { cwd: first.cwd, model: first.model, effort: first.effort, permissionMode: first.permissionMode }
            : undefined,
      })
  }, [session, send])

  // Every session opens at its latest message.
  useEffect(() => {
    stick.current = true
    setAtBottom(true)
  }, [session?.sessionId])

  // Stay pinned to the bottom while content grows (new messages, streaming
  // text, rows being measured), unless the user scrolled up to read.
  useEffect(() => {
    const el = scrollRef.current
    if (el && stick.current) el.scrollTop = el.scrollHeight
  }, [totalSize, live.draft, live.approvals.length, live.status])

  // A new prompt, rows being measured or another session can move the latest prompt in or out of view.
  useEffect(() => {
    if (scrollRef.current) placePin(scrollRef.current)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [promptAt, totalSize, session?.sessionId])

  if (!session) {
    return (
      <div className="flex h-full">
        <EmptyState icon={IconChat} hue={250} title="No session open">
          Pick one on the left, or press ⌘K.
        </EmptyState>
      </div>
    )
  }

  const liveElsewhere = session.livePid !== undefined && !busy
  // A loaded session with nothing in it yet: a fresh one, or one just reset.
  const blank = history.isSuccess && listed.length === 0 && !live.draft && !busy && !failure

  return (
    // A size container: on a narrow pane (a phone, or the chat beside a workspace's agents) the header drops the
    // status label and the readouts, which the status dot and the composer already carry.
    <div className="@container/chat relative flex h-full flex-col">
      <header
        className={cn(
          'group/header flex h-16 shrink-0 items-center gap-3 border-b px-6 transition-[background-color,border-color] duration-200 @max-md/chat:gap-2 @max-md/chat:px-4',
          tag ? `${tag.wash} ${tag.edge}` : 'border-hairline',
        )}
      >
        {/* Without a run here, live.status only defaults to idle; the listed status says whether a run exists. */}
        <StatusDot
          live={liveElsewhere}
          status={liveElsewhere ? undefined : live.status === 'idle' ? session.runStatus : live.status}
          lastModified={session.lastModified}
          now={listedAt}
        />
        <div className="min-w-0 flex-1">
          <h2 className="flex min-w-0 items-center gap-2 text-base font-semibold">
            <ProviderIcon provider={provider} className="size-4 shrink-0" />
            <SessionTitle key={session.sessionId} session={session} />
          </h2>
          <p className="flex min-w-0 items-center gap-1.5 font-mono text-2xs text-ink-3">
            {session.cwd && <FolderTagPicker path={session.cwd} />}
            <span className="truncate">
              {shortPath(session.cwd)}
              {session.gitBranch && session.gitBranch !== 'HEAD' ? ` · ${session.gitBranch}` : ''} · {timeAgo(session.lastModified)}
            </span>
          </p>
        </div>
        <AnimatePresence mode="popLayout" initial={false}>
          {(STATUS_LABEL[live.status] || liveElsewhere) && (
            <motion.span
              key={liveElsewhere ? 'elsewhere' : live.status}
              initial={{ opacity: 0, transform: 'scale(0.9)' }}
              animate={{ opacity: 1, transform: 'scale(1)' }}
              exit={{ opacity: 0, transform: 'scale(0.9)' }}
              transition={{ duration: 0.18, ease }}
              className={cn(
                'rounded-full px-2 py-0.5 text-2xs font-medium @max-md/chat:hidden',
                live.status === 'waiting' && 'bg-waiting/15 text-ink',
                live.status === 'error' && 'bg-error/15 text-ink',
                (live.status === 'running' || liveElsewhere) && 'bg-paper-2 text-ink-2',
              )}
            >
              {liveElsewhere ? 'Open in terminal' : STATUS_LABEL[live.status]}
            </motion.span>
          )}
        </AnimatePresence>
        {/* Readouts share one capsule, split by a hairline; it hides while neither has data. */}
        <div
          className={cn(
            'flex h-7 shrink-0 items-center rounded-full bg-paper-2 p-0.5 empty:hidden @max-sm/chat:hidden',
            "[&>*+*]:relative [&>*+*]:ml-px [&>*+*]:before:absolute [&>*+*]:before:inset-y-1.5 [&>*+*]:before:-left-px [&>*+*]:before:w-px [&>*+*]:before:bg-hairline [&>*+*]:before:content-['']",
          )}
        >
          {meter}
          <SessionCost sessionId={session.sessionId} provider={provider} turnKey={live.lastCost} />
        </div>
        {provider === 'claude' && (
          <RemoteControl
            sessionId={session.sessionId}
            name={session.summary}
            url={live.remote}
            disabled={
              liveElsewhere
                ? 'Open in a terminal; close it there to use Remote Control'
                : getPending(session.sessionId) && rows.length === 0
                  ? 'Send the first message, then continue on your phone'
                  : undefined
            }
          />
        )}
        {headerEnd}
      </header>

      {/* The jump button anchors to this wrapper, so it always sits just above the composer, however tall that gets. */}
      <div className="relative min-h-0 flex-1">
        {blank && (
          <div className="pointer-events-none absolute inset-0 flex">
            <EmptyState icon={IconPen} hue={45} title="Nothing said yet">
              Your first message starts {provider === 'codex' ? 'Codex' : 'Claude'} in{' '}
              <span className="font-mono text-ink-2">{session.cwd?.split('/').pop() || '~'}</span>.
            </EmptyState>
          </div>
        )}
        <FindBar
          rows={listed}
          scrollRef={scrollRef}
          firstRow={() => virtualizer.getVirtualItems()[0]?.index ?? 0}
          onReveal={(row) => {
            stick.current = false
            virtualizer.scrollToIndex(row, { align: 'center' })
          }}
        />
        <div
          ref={scrollRef}
          className="h-full overflow-y-auto py-3"
          onScroll={(e) => {
            const el = e.currentTarget
            const bottom = el.scrollHeight - el.scrollTop - el.clientHeight < 80
            stick.current = bottom
            setAtBottom(bottom)
            placePin(el)
          }}
        >
          {/* One column, centered on the composer's, however wide the pane gets. */}
          <div className="mx-auto w-full max-w-[calc(80ch+3rem)]">
            {history.isPending && <p className="px-6 py-4 text-xs text-ink-3">Loading history…</p>}
            {history.isError && <p className="px-6 py-4 text-xs text-error">Could not load this session. {history.error.message}</p>}
            <SessionCwd value={session.cwd}>
              <div style={{ height: totalSize, position: 'relative' }}>
                {virtualizer.getVirtualItems().map((item) => (
                  <div
                    key={item.key}
                    ref={virtualizer.measureElement}
                    data-index={item.index}
                    className="absolute inset-x-0"
                    style={{ transform: `translateY(${item.start}px)` }}
                  >
                    <Message message={listed[item.index]} results={results} flash={listed[item.index].uuid === flashId} />
                  </div>
                ))}
              </div>
            </SessionCwd>

            {live.draft && (
              <div className="px-6 py-2">
                <div className="w-full max-w-[80ch]">
                  <Markdown text={live.draft} streaming />
                </div>
              </div>
            )}
            {live.status === 'running' && !live.draft && <Working provider={provider} phase={live.phase} since={live.since} />}

            <div className="space-y-2 px-6">
              <AnimatePresence>
                {failure && (
                  <ErrorCard
                    key={failure}
                    text={failure}
                    code={lastError ? undefined : live.errorCode}
                    provider={provider}
                    prompt={retry}
                    disabled={liveElsewhere}
                    onRetry={() => {
                      stick.current = true
                      live.send(retry, pickFor(session.sessionId))
                    }}
                  />
                )}
              </AnimatePresence>
            </div>
          </div>
        </div>

        <AnimatePresence>
          {pin && promptAt >= 0 && (
            <motion.div
              key="pin"
              initial={{ opacity: 0, transform: 'translateY(-4px)' }}
              animate={{ opacity: 1, transform: 'translateY(0px)' }}
              exit={{ opacity: 0, transition: { duration: 0.1 } }}
              transition={{ duration: 0.16, ease }}
              className="scroll-rise pointer-events-none absolute inset-x-0 top-0 z-10 pt-2 pb-6"
            >
              <div className="mx-auto flex w-full max-w-[calc(80ch+3rem)] justify-end px-6">
                <button
                  type="button"
                  onClick={jumpToPrompt}
                  aria-label={`Jump to your last message: ${promptText(listed[promptAt])}`}
                  className="squircle pressable pointer-events-auto flex max-w-[72ch] min-w-0 items-start gap-2 rounded-lg bg-paper-2 px-3 py-2 text-left ring-1 ring-hairline transition-colors duration-150 hover:bg-paper-3"
                >
                  <span className="line-clamp-2 min-w-0 text-xs break-words text-ink-2">{promptText(listed[promptAt])?.replace(/\s+/g, ' ')}</span>
                  {pin === 'above' ? (
                    <IconUp className="mt-px size-3.5 shrink-0 text-ink-3" aria-hidden />
                  ) : (
                    <IconDown className="mt-px size-3.5 shrink-0 text-ink-3" aria-hidden />
                  )}
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/*
          Content sinks into the page at the bottom edge instead of being cut off.
          Shown only while there is more below, so the last line is never faded.
        */}
        <div
          aria-hidden
          className={cn(
            'scroll-sink pointer-events-none absolute inset-x-0 bottom-0 h-16 transition-opacity duration-200 ease-out',
            atBottom ? 'opacity-0' : 'opacity-100',
          )}
        />

        <AnimatePresence>
          {!atBottom && rows.length > 0 && (
            <motion.button
              type="button"
              initial={{ opacity: 0, transform: 'translateY(8px) scale(0.95)' }}
              animate={{ opacity: 1, transform: 'translateY(0px) scale(1)' }}
              exit={{ opacity: 0, transform: 'translateY(8px) scale(0.95)', transition: { duration: 0.12 } }}
              transition={{ duration: 0.2, ease }}
              onClick={() => {
                stick.current = true
                scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' })
              }}
              className={cn(
                'squircle pressable absolute left-1/2 -translate-x-1/2 rounded-full bg-ink px-3 py-1.5 text-2xs font-medium text-paper transition-[bottom] duration-200',
                // Above the compaction card or the context warning while one floats here.
                live.compaction ? 'bottom-[5.5rem]' : fill.level ? 'bottom-[4.25rem]' : 'bottom-3',
              )}
            >
              Jump to latest
            </motion.button>
          )}
        </AnimatePresence>

        {/* One floating slot above the composer: a compaction in progress, else the context warning. */}
        <div className="pointer-events-none absolute inset-x-0 bottom-3 z-20 flex justify-center px-6">
          {live.compaction ? (
            <Compacting compaction={live.compaction} tokens={live.compaction.preTokens ?? contextWindow?.used} onDismiss={live.dismissCompaction} />
          ) : (
            <ContextWarning
              level={fill.level}
              percent={fill.percent}
              used={contextWindow?.used ?? 0}
              size={contextWindow?.size ?? 0}
              provider={provider}
              canCompact={!busy && !liveElsewhere && rows.length > 0}
              onCompact={provider === 'claude' ? () => live.send('/compact', {}) : undefined}
              onDismiss={fill.dismiss}
            />
          )}
        </div>
      </div>

      {/*
        A question, a plan or an approval waits here, docked above the composer,
        so it never sinks into a long stream or under the scroll position.
      */}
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
              ) : a.toolName === 'ExitPlanMode' && typeof a.input.plan === 'string' ? (
                <PlanCard key={a.id} approval={a} afterPlan={live.afterPlan} focused={i === 0} onDecide={(d, m) => live.decide(a.id, d, m)} />
              ) : (
                <ApprovalCard key={a.id} approval={a} focused={i === 0} onDecide={(d, m) => live.decide(a.id, d, m)} />
              ),
            )}
          </AnimatePresence>
        </div>
      </div>

      <Composer
        key={session.sessionId}
        sessionId={session.sessionId}
        cwd={session.cwd}
        provider={provider}
        status={live.status}
        // A fresh session shows the mode it will start in until the server reports one.
        mode={live.mode ?? getPending(session.sessionId)?.permissionMode}
        liveElsewhere={liveElsewhere}
        canCompact={rows.length > 0}
        agent={agent}
        onSend={(text, opts) => {
          stick.current = true
          // A session opened by Clear is created by its first message.
          const p = takeNewSession(session.sessionId)
          // Starts in the session's mode; a typed `/plan` rides on the message (`opts`), so approving the plan returns to that mode.
          const newSession = p && { cwd: p.cwd, model: p.model, effort: p.effort, permissionMode: p.permissionMode }
          live.send(text, { ...opts, newSession })
        }}
        onSetMode={live.setMode}
        afterPlan={live.afterPlan}
        onSetAfterPlan={live.setAfterPlan}
        onClear={
          onOpenSession && session.cwd
            ? (pick) => {
                const sessionId = crypto.randomUUID()
                // The fresh session keeps this one's permission mode (the one plan mode returns to, if planning), model and effort.
                const mode = live.mode === 'plan' ? (live.afterPlan ?? 'default') : (live.mode ?? 'default')
                const permissionMode = mode === 'acceptEdits' || mode === 'bypassPermissions' ? mode : 'default'
                addPending({ sessionId, provider: 'claude', cwd: session.cwd!, permissionMode, ...pick, prompt: '', createdAt: Date.now() })
                onOpenSession(sessionId)
              }
            : undefined
        }
        onReset={
          provider === 'claude'
            ? async (pick) => {
                const id = session.sessionId
                try {
                  const { cwd } = await api<{ cwd?: string }>('/api/sessions/reset', {
                    method: 'POST',
                    headers: { 'content-type': 'application/json' },
                    body: JSON.stringify({ sessionId: id }),
                  })
                  // Same id, nothing in it: the next message starts a fresh transcript here, in the same mode, model and effort.
                  const mode = live.mode === 'plan' ? (live.afterPlan ?? 'default') : (live.mode ?? 'default')
                  const permissionMode = mode === 'acceptEdits' || mode === 'bypassPermissions' ? mode : 'default'
                  addPending({ sessionId: id, provider: 'claude', cwd: cwd ?? session.cwd ?? '', permissionMode, ...pick, prompt: '', createdAt: Date.now() })
                  live.reset()
                  queryClient.setQueryData(['messages', id], [])
                  queryClient.removeQueries({ queryKey: ['context', id] })
                  void queryClient.invalidateQueries({ queryKey: ['sessions'] })
                  return undefined
                } catch (err) {
                  return err instanceof Error ? err.message.replace(/^\d{3}\s+/, '').replace(/^\{"error":"(.*)"\}$/, '$1') : 'Could not reset this session.'
                }
              }
            : undefined
        }
        onInterrupt={live.interrupt}
        autoFocus
        lastModel={lastModel}
      />
    </div>
  )
}
