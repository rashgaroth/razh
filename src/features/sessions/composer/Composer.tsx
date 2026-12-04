import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { AnimatePresence, motion } from 'motion/react'
import { useDeferredValue, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import IconSend from '~icons/solar/arrow-up-bold-duotone'
import IconStop from '~icons/solar/stop-bold-duotone'
import IconAttach from '~icons/solar/paperclip-bold-duotone'
import IconFolder from '~icons/solar/folder-with-files-bold-duotone'
import IconUpload from '~icons/solar/upload-minimalistic-bold-duotone'
import IconRemove from '~icons/solar/close-circle-bold-duotone'
import IconDocument from '~icons/solar/document-text-bold-duotone'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { api } from '@/lib/api'
import {
  continueList,
  hasPlan,
  imageMarker,
  insertToken,
  markerAt,
  markersIn,
  segments,
  stripPlan,
  toMarkdown,
  triggerAt,
  type Trigger,
} from './tokens'
import type { Provider } from '@/lib/types'
import type { PermissionMode, RunStatus } from '@/lib/ws'
import { cn } from '@/lib/utils'
import { NO_ATTACHMENTS, useDrafts } from './drafts'
import { agentRows } from './agents'
import { accepts, toAttachments } from './attachments'
import { EffortPicker, ModelPicker } from '../new/ModelPicker'
import { ModeMenu } from './ModeMenu'
import { ModeSweep } from './ModeSweep'
import { Highlight } from './Highlight'
import { useSessionPick } from './pick'
import { SessionActions } from './SessionActions'
import { Suggestions, type SuggestionRow } from './Suggestions'
import type { AppMode, Attached, SendOptions } from '../useLiveSession'

const ease = [0.23, 1, 0.32, 1] as const

type Command = { name: string; description: string; argumentHint: string; aliases?: string[]; builtin?: boolean }

/** Commands this app handles itself or passes through; listed first. */
const APP_COMMANDS: Command[] = [
  { name: 'clear', description: 'Start fresh in this folder', argumentHint: '' },
  { name: 'compact', description: 'Summarise the conversation to free context', argumentHint: '[instructions]' },
  { name: 'plan', description: 'Plan first, no edits until you approve', argumentHint: '' },
  { name: 'reset', description: 'Erase this chat and start over in this session', argumentHint: '' },
]

/** Ranks by name prefix, then name, then description. */
function rankCommands(list: Command[], q: string) {
  const needle = q.toLowerCase()
  if (!needle) return list
  const score = (c: Command) => {
    const name = c.name.toLowerCase()
    if (name.startsWith(needle) || c.aliases?.some((a) => a.toLowerCase().startsWith(needle))) return 0
    if (name.includes(needle)) return 1
    if (c.description.toLowerCase().includes(needle)) return 2
    return 3
  }
  return list
    .map((c) => ({ c, s: score(c) }))
    .filter((x) => x.s < 3)
    .sort((a, b) => a.s - b.s)
    .map((x) => x.c)
}

/** The comet's color per mode, matching the mode icons. */
const SWEEP_COLOR: Partial<Record<PermissionMode, string>> = {
  default: 'var(--status-running)',
  acceptEdits: 'var(--mode-edit)',
  bypassPermissions: 'var(--status-error)',
  plan: 'var(--plan)',
}

const card = 'squircle min-w-56 rounded-lg border-hairline bg-paper p-1 shadow-none duration-150 ease-out data-[state=closed]:duration-100'
const tool =
  'squircle pressable grid size-7 shrink-0 place-items-center rounded-md text-ink-3 transition-colors duration-150 hover:bg-paper-3 hover:text-ink disabled:pointer-events-none disabled:opacity-40'

export function Composer({
  sessionId,
  cwd,
  provider,
  status,
  mode,
  liveElsewhere,
  canCompact,
  onSend,
  onSetMode,
  afterPlan,
  onSetAfterPlan,
  onClear,
  onReset,
  onInterrupt,
  autoFocus,
  lastModel,
  selection,
  newSession,
  blocked,
}: {
  sessionId: string
  cwd?: string
  provider: Provider
  status: RunStatus
  mode?: PermissionMode
  liveElsewhere: boolean
  canCompact: boolean
  onSend: (text: string, opts: Omit<SendOptions, 'newSession'>) => void
  onSetMode: (mode: AppMode) => void
  afterPlan?: PermissionMode
  onSetAfterPlan: (mode: AppMode) => void
  /** Opens a fresh session in this folder, carrying the model and effort picked here. */
  onClear?: (pick: { model?: string; effort?: string }) => void
  /** Erases this session's conversation and keeps the session; resolves to why it could not. */
  onReset?: (pick: { model?: string; effort?: string }) => Promise<string | undefined>
  onInterrupt: () => void
  autoFocus?: boolean
  /** The model the transcript last used, shown until a model is picked. */
  lastModel?: string
  /**
   * Model and effort held by the caller instead of remembered per session: the
   * New session page, where the model list spans every provider and the pick
   * travels with the first message as the session's options.
   */
  selection?: { value: string; effort: string; setModel: (v: string) => void; setEffort: (v: string) => void }
  /** The composer of a session that does not exist yet: the mode menu shows for Codex too, since a thread takes its policy at start. */
  newSession?: boolean
  /** Why sending is not possible yet (no folder picked); shown as the placeholder, and Send stays off. */
  blocked?: string
}) {
  const claude = provider === 'claude'
  const agentName = claude ? 'Claude' : 'Codex'
  // The draft lives in a store per session, so switching sessions and coming back keeps it.
  const text = useDrafts((s) => s.text[sessionId] ?? '')
  const attachments = useDrafts((s) => s.attachments[sessionId] ?? NO_ATTACHMENTS)
  const setText = (next: string) => useDrafts.getState().setText(sessionId, next)
  const setAttachments = (update: Attached[] | ((prev: Attached[]) => Attached[])) => useDrafts.getState().setAttachments(sessionId, update)
  const [caret, setCaret] = useState(() => text.length)
  const [problem, setProblem] = useState<string>()
  const [tookOver, setTookOver] = useState(false)
  const [focused, setFocused] = useState(false)
  const [dragging, setDragging] = useState(false)
  const [active, setActive] = useState(0)
  /** Start of a trigger the user closed with Esc; it stays closed until the caret leaves it. */
  const [dismissed, setDismissed] = useState<number>()
  const ref = useRef<HTMLTextAreaElement>(null)
  const backdrop = useRef<HTMLDivElement>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const nextCaret = useRef<number>(undefined)
  const listId = useId()
  const busy = status === 'running' || status === 'waiting'
  const locked = liveElsewhere && !tookOver
  const own = useSessionPick(sessionId, provider, lastModel)
  // A caller-held pick sends nothing itself: the caller starts the session with it.
  const sel = selection ? { ...selection, send: {} } : own

  useEffect(() => {
    if (autoFocus && !locked) ref.current?.focus({ preventScroll: true })
  }, [autoFocus, locked])

  // Put the caret where an insert left it, after React wrote the new text.
  useLayoutEffect(() => {
    if (nextCaret.current === undefined || !ref.current) return
    ref.current.setSelectionRange(nextCaret.current, nextCaret.current)
    setCaret(nextCaret.current)
    nextCaret.current = undefined
  }, [text])

  const commands = useQuery({
    queryKey: ['commands', cwd],
    queryFn: () => api<Command[]>(`/api/commands?sessionId=${sessionId}&cwd=${encodeURIComponent(cwd!)}`),
    enabled: claude && !!cwd && focused,
    staleTime: 5 * 60_000,
  })
  const allCommands = useMemo(() => {
    const taken = new Set(APP_COMMANDS.map((c) => c.name))
    return [...APP_COMMANDS, ...(commands.data ?? []).filter((c) => !c.builtin && !taken.has(c.name))]
  }, [commands.data])
  const known = useMemo(() => new Set(allCommands.flatMap((c) => [c.name, ...(c.aliases ?? [])])), [allCommands])

  const found = focused ? triggerAt(text, caret) : undefined
  const trigger: Trigger | undefined = found && found.start !== dismissed && (claude || found.kind === '@') ? found : undefined
  const fileQuery = useDeferredValue(trigger?.kind === '@' ? trigger.query : '')
  const files = useQuery({
    queryKey: ['files', cwd, fileQuery],
    queryFn: () => api<string[]>(`/api/fs/files?cwd=${encodeURIComponent(cwd!)}&q=${encodeURIComponent(fileQuery)}`),
    enabled: !!cwd && trigger?.kind === '@',
    placeholderData: keepPreviousData,
    staleTime: 30_000,
    // An error should say so now, not after three silent retries.
    retry: false,
  })

  const rows: SuggestionRow[] = useMemo(() => {
    if (!trigger) return []
    if (trigger.kind === '@') {
      const agents = claude ? agentRows(trigger.query) : []
      // The server ends folders in `/`; they lead, under their own label when anything else is listed.
      const paths = files.data ?? []
      const folders = paths.filter((p) => p.endsWith('/'))
      const plain = paths.filter((p) => !p.endsWith('/'))
      const labelled = agents.length > 0 || (folders.length > 0 && plain.length > 0)
      return [
        ...agents,
        ...folders.map((f) => ({ key: f, label: f, group: labelled ? 'Folders' : undefined })),
        ...plain.map((f) => ({ key: f, label: f, group: labelled ? 'Files' : undefined })),
      ]
    }
    return rankCommands(allCommands, trigger.query).map((c) => ({
      key: c.name,
      label: `/${c.name}`,
      hint: c.argumentHint || undefined,
      detail: c.description,
      group: APP_COMMANDS.includes(c) ? 'Commands' : 'Skills',
    }))
  }, [trigger, files.data, allCommands, claude])
  const listStatus = !trigger
    ? undefined
    : trigger.kind === '@'
      ? rows.some((r) => r.group === 'Agents')
        ? undefined
        : !cwd
        ? 'This session has no folder to search.'
        : files.isError
        ? 'Could not list files in this folder.'
        : !files.data
          ? 'Looking…'
          : rows.length === 0
            ? 'No file or folder matches.'
            : undefined
      : rows.length === 0
        ? commands.isLoading
          ? 'Loading skills…'
          : commands.isError
            ? 'Could not load skills.'
            : 'No command matches.'
        : undefined
  const showList = !!trigger && !locked
  const activeRow = Math.min(active, Math.max(rows.length - 1, 0))

  // A new token or query starts at the top of the list.
  const triggerKey = trigger ? `${trigger.kind}${trigger.start}:${trigger.query}` : ''
  const [activeFor, setActiveFor] = useState(triggerKey)
  if (activeFor !== triggerKey) {
    setActiveFor(triggerKey)
    setActive(0)
  }

  const planOn = claude && (hasPlan(text) || mode === 'plan')
  const bypassOn = claude && mode === 'bypassPermissions' && !planOn
  // A real mode change (not a typed `/plan`) sends one comet of the new mode's color around the edge.
  const [sweptMode, setSweptMode] = useState(mode)
  const [sweep, setSweep] = useState(0)
  if (sweptMode !== mode) {
    setSweptMode(mode)
    setSweep((n) => n + 1)
  }

  function edit(next: string, at: number) {
    nextCaret.current = at
    setText(next)
  }

  function pick(index: number, again: boolean) {
    const row = rows[index]
    if (!trigger || !row) return
    const value = trigger.kind === '/' ? row.key : row.label
    const out = insertToken(text, trigger, value)
    // Tab on a folder walks into it: no space after the `/`, so the list goes on with what is inside.
    if (again && trigger.kind === '@' && value.endsWith('/')) {
      edit(out.text.slice(0, out.caret - 1) + out.text.slice(out.caret), out.caret - 1)
      setDismissed(undefined)
      return
    }
    // Tab on a command leaves a fresh `/` so the next pick can follow.
    if (again && trigger.kind === '/') edit(`${out.text.slice(0, out.caret)}/${out.text.slice(out.caret)}`, out.caret + 1)
    else edit(out.text, out.caret)
    setDismissed(undefined)
  }

  function insertAtCaret(token: string) {
    const el = ref.current
    // Read the live value: this also runs after a file finished reading.
    const current = el?.value ?? text
    const at = el?.selectionStart ?? current.length
    const pad = at > 0 && !/\s/.test(current[at - 1]) ? ' ' : ''
    edit(current.slice(0, at) + pad + token + current.slice(at), at + pad.length + token.length)
    setDismissed(undefined)
    el?.focus({ preventScroll: true })
  }

  /** Images land in the text as `[Image #n]` where the caret is, like the CLI; PDFs sit above the text. */
  async function attach(list: File[]) {
    if (!list.length) return
    const { added, problem } = await toAttachments(list, attachments, claude)
    setProblem(problem)
    if (!added.length) return
    let next = Math.max(0, ...attachments.map((a) => a.n ?? 0))
    const numbered = added.map((a) => (a.kind === 'image' ? { ...a, n: ++next, name: `Image #${next}` } : a))
    setAttachments((a) => [...a, ...numbered])
    const markers = numbered.flatMap((a) => (a.n ? [imageMarker(a.n)] : []))
    if (markers.length) insertAtCaret(`${markers.join(' ')} `)
  }

  function remove(id: string) {
    setAttachments((list) => {
      const gone = list.find((a) => a.id === id)
      if (gone) URL.revokeObjectURL(gone.url)
      return list.filter((a) => a.id !== id)
    })
  }

  function reset() {
    setText('')
    setCaret(0)
    setAttachments([])
    setProblem(undefined)
    setDismissed(undefined)
  }

  /** What this session runs on, for Clear and Reset to carry: the shown model (unless default) and effort. */
  function current() {
    const model = sel.value.slice(sel.value.indexOf(':') + 1)
    return { model: model === 'default' ? undefined : model, effort: sel.effort || undefined }
  }
  const clear = () => onClear?.(current())
  const resetChat = () => void onReset?.(current()).then(setProblem)

  function submit() {
    if (locked || blocked) return
    // A trigger character left on its own (after Tab) is not part of the message.
    let value = text.replace(/(^|\s)[/@]\s*$/, '$1').trim()
    let permissionMode: AppMode | undefined
    // Images go in the order their markers appear; one whose marker was deleted is dropped.
    const files = [
      ...markersIn(value).flatMap((n) => attachments.filter((a) => a.n === n)),
      ...attachments.filter((a) => a.kind === 'pdf'),
    ]
    if (claude) {
      if (value === '/clear' && !files.length && onClear) {
        reset()
        clear()
        return
      }
      if (value === '/reset' && !files.length && onReset) {
        reset()
        resetChat()
        return
      }
      if (value === '/plan' && !files.length) {
        reset()
        onSetMode('plan')
        return
      }
      if (hasPlan(value)) {
        value = stripPlan(value)
        permissionMode = 'plan'
      }
    }
    if (!value && !files.length) return
    // WhatsApp-style *bold* and ~strike~ go out as Markdown, which Claude and the transcript read.
    onSend(toMarkdown(value), { attachments: files, permissionMode, ...sel.send })
    reset()
  }

  const pdfs = attachments.filter((a) => a.kind === 'pdf')
  const canSend = !!text.trim() || pdfs.length > 0
  // The image under the caret, shown above the composer (the list wins when both apply).
  const onMarker = focused && !showList ? markerAt(text, caret) : undefined
  const previewed = onMarker && attachments.find((a) => a.n === onMarker.n)
  const stop = busy && !canSend

  return (
    <div className="px-6 pt-2 pb-4">
      <AnimatePresence initial={false}>
        {locked && (
          <motion.div
            initial={{ opacity: 0, transform: 'translateY(4px)' }}
            animate={{ opacity: 1, transform: 'translateY(0px)' }}
            exit={{ opacity: 0, transition: { duration: 0.1 } }}
            transition={{ duration: 0.2, ease }}
            className="mx-auto mb-2 flex max-w-[80ch] items-center gap-3 rounded-md bg-paper-2 px-3 py-2 text-2xs text-ink-2"
          >
            <span className="flex-1">
              This session is open in a terminal. Sending from here runs a second copy, and the two will drift apart.
            </span>
            <button
              type="button"
              onClick={() => {
                setTookOver(true)
                requestAnimationFrame(() => ref.current?.focus({ preventScroll: true }))
              }}
              className="pressable shrink-0 rounded-md bg-ink px-2.5 py-1 font-medium text-paper"
            >
              Take over
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      <div className="relative mx-auto max-w-[80ch]">
        {previewed && (
          <div className="squircle absolute bottom-full left-0 z-20 mb-2 flex items-center gap-3 rounded-lg border border-hairline bg-paper p-1.5 pr-3">
            <img src={previewed.url} alt={previewed.name} className="squircle max-h-28 max-w-48 rounded-md bg-paper-3 object-contain" />
            <span className="flex flex-col gap-0.5">
              <span className="text-xs font-medium">{previewed.name}</span>
              <span className="text-2xs text-ink-3">
                <kbd>⌫</kbd> removes it
              </span>
            </span>
          </div>
        )}
        {showList && trigger && (
          <Suggestions
            id={listId}
            rows={rows}
            active={activeRow}
            status={listStatus}
            multi={trigger.kind === '/'}
            opens={trigger.kind === '@' && !!rows[activeRow]?.label.endsWith('/')}
            onPick={(i) => pick(i, false)}
            onHover={setActive}
          />
        )}

        <motion.div
          layoutId="composer-box"
          transition={{ duration: 0.3, ease }}
          data-plan={planOn}
          data-bypass={bypassOn}
          onDragOver={(e) => {
            if (locked || !e.dataTransfer.types.includes('Files')) return
            e.preventDefault()
            setDragging(true)
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            if (locked || !e.dataTransfer.files.length) return
            e.preventDefault()
            setDragging(false)
            void attach([...e.dataTransfer.files])
          }}
          className={cn(
            'squircle plan-glow relative rounded-lg bg-paper-2 p-1.5 transition-[box-shadow,opacity] duration-150',
            'focus-within:ring-1 focus-within:ring-ink-3/40',
            dragging && 'ring-1 ring-ink-3',
            locked && 'opacity-60',
          )}
        >
          {claude && sweep > 0 && (
            <ModeSweep key={sweep} color={SWEEP_COLOR[mode ?? 'default'] ?? 'var(--ink-3)'} onRing={planOn || bypassOn} />
          )}
          <AnimatePresence initial={false}>
            {pdfs.length > 0 && (
              <motion.ul
                key="strip"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0, transition: { duration: 0.1 } }}
                transition={{ duration: 0.16, ease }}
                className="flex flex-wrap gap-1.5 px-0.5 pt-0.5 pb-1.5"
                aria-label="Attachments"
              >
                <AnimatePresence initial={false}>
                  {pdfs.map((a) => (
                    <motion.li
                      key={a.id}
                      layout="position"
                      initial={{ opacity: 0, transform: 'scale(0.95)' }}
                      animate={{ opacity: 1, transform: 'scale(1)' }}
                      exit={{ opacity: 0, transform: 'scale(0.95)', transition: { duration: 0.1 } }}
                      transition={{ duration: 0.16, ease }}
                      className="squircle group flex h-8 items-center gap-2 rounded-md bg-paper py-1 pr-1 pl-1 ring-1 ring-hairline ring-inset"
                    >
                      <span className="grid h-6 w-9 shrink-0 place-items-center rounded-sm bg-paper-3">
                        <IconDocument className="size-3.5 text-ink-3" aria-hidden />
                      </span>
                      <span className="max-w-40 truncate text-2xs font-medium">{a.name}</span>
                      <button
                        type="button"
                        onClick={() => remove(a.id)}
                        aria-label={`Remove ${a.name}`}
                        className="pressable grid size-6 place-items-center rounded-sm text-ink-3 transition-colors duration-150 hover:bg-paper-2 hover:text-ink"
                      >
                        <IconRemove className="size-3.5" />
                      </button>
                    </motion.li>
                  ))}
                </AnimatePresence>
              </motion.ul>
            )}
          </AnimatePresence>

            <div className="relative min-w-0">
              <div
                ref={backdrop}
                aria-hidden
                className="pointer-events-none absolute inset-0 overflow-hidden px-2 pt-1.5 pb-1 text-sm leading-5 break-words whitespace-pre-wrap text-ink"
              >
                {segments(text, (n) => known.has(n)).map((segment, i) => (
                  <Highlight key={i} segment={segment} />
                ))}
                {/* Keeps a trailing newline as tall as the textarea draws it. */}
                {'​'}
              </div>
              <textarea
                ref={ref}
                value={text}
                disabled={locked}
                rows={1}
                onChange={(e) => {
                  setText(e.target.value)
                  setCaret(e.target.selectionStart)
                }}
                onSelect={(e) => setCaret(e.currentTarget.selectionStart)}
                onFocus={() => setFocused(true)}
                onBlur={() => setFocused(false)}
                onScroll={(e) => backdrop.current && (backdrop.current.scrollTop = e.currentTarget.scrollTop)}
                onPaste={(e) => {
                  const pasted = [...e.clipboardData.files]
                  if (!pasted.length) return
                  e.preventDefault()
                  void attach(pasted)
                }}
                onKeyDown={(e) => {
                  if (e.nativeEvent.isComposing) return
                  // An image marker deletes as one piece, like a chip.
                  const el = e.currentTarget
                  if (e.key === 'Backspace' && !e.metaKey && !e.altKey && el.selectionStart === el.selectionEnd) {
                    const m = markerAt(text, el.selectionStart)
                    if (m && m.end === el.selectionStart) {
                      e.preventDefault()
                      return edit(text.slice(0, m.start) + text.slice(m.end).replace(/^ (?= |$)/, ''), m.start)
                    }
                  }
                  if (showList && trigger) {
                    const n = rows.length
                    if (e.key === 'ArrowDown' && n) {
                      e.preventDefault()
                      return setActive((activeRow + 1) % n)
                    }
                    if (e.key === 'ArrowUp' && n) {
                      e.preventDefault()
                      return setActive((activeRow - 1 + n) % n)
                    }
                    if ((e.key === 'Enter' || e.key === 'Tab') && n && !e.shiftKey) {
                      e.preventDefault()
                      return pick(activeRow, e.key === 'Tab')
                    }
                    if (e.key === 'Escape') {
                      e.preventDefault()
                      // A lone `/` or `@` goes with the list.
                      if (!trigger.query) edit(text.slice(0, trigger.start) + text.slice(trigger.end), trigger.start)
                      else setDismissed(trigger.start)
                      return
                    }
                  }
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault()
                    submit()
                  }
                  // Shift+Enter in a list starts the next item (`- `, `2. `); on an empty item it ends the list.
                  if (e.key === 'Enter' && e.shiftKey && el.selectionStart === el.selectionEnd) {
                    const next = continueList(text, el.selectionStart)
                    if (next) {
                      e.preventDefault()
                      edit(next.text, next.caret)
                    }
                  }
                  if (e.key === 'Escape' && busy) onInterrupt()
                }}
                placeholder={blocked ?? (busy ? 'Queue a follow-up, Esc to interrupt' : claude ? `Message ${agentName}, / for skills, @ for files` : `Message ${agentName}`)}
                aria-label="Message"
                aria-controls={showList ? listId : undefined}
                aria-expanded={showList}
                aria-autocomplete="list"
                aria-activedescendant={showList && rows.length ? `${listId}-${activeRow}` : undefined}
                className="relative block max-h-60 min-h-7 w-full resize-none bg-transparent px-2 pt-1.5 pb-1 text-sm leading-5 text-transparent caret-ink outline-none [field-sizing:content] [scrollbar-width:none] placeholder:text-ink-3 selection:bg-ink/15"
              />
            </div>

          <div className="mt-0.5 flex items-center gap-0.5">
            <DropdownMenu modal={false}>
              <DropdownMenuTrigger asChild>
                <button type="button" aria-label="Attach" disabled={locked} className={tool}>
                  <IconAttach className="size-4" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent side="top" align="start" sideOffset={8} className={card} onCloseAutoFocus={(e) => e.preventDefault()}>
                <DropdownMenuItem className="gap-2.5 rounded-md py-1.5 pr-2.5 pl-2 text-xs focus:bg-paper-2" disabled={!cwd} onSelect={() => insertAtCaret('@')}>
                  <IconFolder className="size-4 text-ink-3" aria-hidden />
                  <span className="flex-1">File in this folder</span>
                  <kbd className="font-mono text-2xs text-ink-3">@</kbd>
                </DropdownMenuItem>
                <DropdownMenuItem className="gap-2.5 rounded-md py-1.5 pr-2.5 pl-2 text-xs focus:bg-paper-2" onSelect={() => fileInput.current?.click()}>
                  <IconUpload className="size-4 text-ink-3" aria-hidden />
                  <span className="flex-1">{claude ? 'Upload image or PDF' : 'Upload image'}</span>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <input
              ref={fileInput}
              type="file"
              multiple
              accept={accepts(claude)}
              className="hidden"
              onChange={(e) => {
                void attach([...(e.target.files ?? [])])
                e.target.value = ''
                ref.current?.focus({ preventScroll: true })
              }}
            />

            {/* One control for the mode; a typed `/plan` shows as Plan for this message. */}
            {(claude || newSession) && (
              <ModeMenu
                mode={mode}
                planned={planOn && mode !== 'plan'}
                afterPlan={afterPlan}
                busy={busy}
                onChange={onSetMode}
                onAfterPlan={onSetAfterPlan}
              />
            )}

            {/* What the next message runs on; a pick holds for the messages after it. */}
            <ModelPicker compact only={selection ? undefined : provider} value={sel.value} onChange={sel.setModel} disabled={locked} />
            <EffortPicker compact model={sel.value} value={sel.effort} onChange={sel.setEffort} disabled={locked} />
            <span className="flex-1" />
            {claude && onClear && (
              <SessionActions
                canCompact={canCompact && !busy && !locked}
                onCompact={() => onSend('/compact', { attachments: [], ...sel.send })}
                onClear={clear}
                canReset={!!onReset && !busy && !locked}
                onReset={resetChat}
              />
            )}
            <button
              type="button"
              aria-label={stop ? 'Interrupt' : 'Send'}
              disabled={locked || !!blocked || (!busy && !canSend)}
              onClick={() => (stop ? onInterrupt() : submit())}
              className="squircle pressable relative grid size-7 shrink-0 place-items-center overflow-hidden rounded-md bg-ink text-paper disabled:opacity-30"
            >
              <AnimatePresence initial={false} mode="popLayout">
                <motion.span
                  key={stop ? 'stop' : 'send'}
                  initial={{ opacity: 0, scale: 0.6, filter: 'blur(2px)' }}
                  animate={{ opacity: 1, scale: 1, filter: 'blur(0px)' }}
                  exit={{ opacity: 0, scale: 0.6, filter: 'blur(2px)' }}
                  transition={{ duration: 0.16, ease }}
                  className="grid place-items-center"
                >
                  {stop ? <IconStop className="size-3.5" /> : <IconSend className="size-4" />}
                </motion.span>
              </AnimatePresence>
            </button>
          </div>
        </motion.div>

        <AnimatePresence>
          {problem && (
            <motion.p
              role="status"
              initial={{ opacity: 0, transform: 'translateY(-4px)' }}
              animate={{ opacity: 1, transform: 'translateY(0px)' }}
              exit={{ opacity: 0, transition: { duration: 0.1 } }}
              transition={{ duration: 0.18, ease }}
              className="mt-1.5 px-1 text-2xs text-ink-3"
            >
              {problem}
            </motion.p>
          )}
        </AnimatePresence>
      </div>
    </div>
  )
}
