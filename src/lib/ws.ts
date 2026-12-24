import { useSyncExternalStore } from 'react'
import { bootstrap } from './api'
import type { Provider } from './types'

type Listener = (event: ServerEvent) => void

export type ServerEvent = { sessionId: string } & (
  | { type: 'status'; status: RunStatus; error?: string; errorCode?: string; permissionMode?: PermissionMode; /** While in plan mode: the mode it returns to. */ afterPlan?: PermissionMode }
  | { type: 'message'; message: import('./types').HistoryMessage }
  | { type: 'delta'; text: string }
  | { type: 'phase'; phase: Phase['kind']; tool?: string; retry?: Phase['retry']; since?: number }
  | { type: 'approval'; approval: Approval }
  | { type: 'approval-done'; id: string }
  | { type: 'turn-end'; costUsd?: number; isError: boolean }
  /** Remote Control on this session's run: its claude.ai link, or no url once off. */
  | { type: 'remote'; url?: string }
  /** `/clear` moved the conversation to a new session id. */
  | { type: 'moved'; to: string }
  /** Claude Code compacting the conversation: from its start until done (with sizes) or failed. */
  | ({ type: 'compact' } & Compaction)
  /** The subagents of the run's latest turn (and any still running from before), whole on every change. */
  | { type: 'agents'; agents: SubAgent[] }
  /** The session shell's output; `replay` carries everything kept so far, for a view that just attached. */
  | { type: 'term-data'; data: string; replay?: boolean }
  /** The session shell ended (typed `exit`, killed, or its process died). */
  | { type: 'term-exit'; code: number | null }
)

/** A subagent Claude spawned (mirrors `server/claude/subagents.ts`); its id names its transcript. */
export type SubAgent = {
  id: string
  toolUseId?: string
  /** Its subagent type, e.g. Explore or Plan. */
  type?: string
  /** What it was asked to do. */
  description: string
  /** What it is doing now, in the present tense. */
  activity?: string
  /** The CLI's short summary of its work so far, or its result once done. */
  summary?: string
  status: 'running' | 'completed' | 'failed' | 'stopped'
  startedAt: number
  endedAt?: number
  lastTool?: string
  toolUses: number
  tokens: number
}

/** A compaction as the chat shows it; the CLI reports no progress between start and end. */
export type Compaction = {
  state: 'running' | 'done' | 'failed'
  since?: number
  trigger?: 'manual' | 'auto'
  preTokens?: number
  postTokens?: number
  durationMs?: number
  error?: string
}

/** An app-wide event: the schedule list changed, a chat's to-do note did, a workspace did, the agent queue did, or WhatsApp's link did. */
export type AppEvent =
  | { type: 'schedules' }
  | { type: 'todos'; sessionId: string }
  | { type: 'workspace'; workspaceId: string }
  | { type: 'queue' }
  | { type: 'whatsapp' }

/** What a running agent is doing: thinking, running a tool (by name), writing its reply, or retrying a failed API call. */
export type Phase = {
  kind: 'thinking' | 'tool' | 'writing' | 'retrying'
  tool?: string
  /** The next try of a failed API call, of how many; `network` when no answer came at all. */
  retry?: { attempt: number; max: number; network: boolean }
}

export type RunStatus = 'running' | 'waiting' | 'idle' | 'error'

export type PermissionMode = 'default' | 'acceptEdits' | 'plan' | 'bypassPermissions' | 'dontAsk' | 'auto'

/** A file sent with a message, base64 without the data-URL prefix. */
/** Something sent with a message: an image or PDF (base64), or a long paste (`text`, plain text). */
export type Attachment = { kind: 'image' | 'pdf' | 'text'; name: string; mediaType: string; data: string }

/** An attachment as the composer holds it: the payload plus a preview URL for the optimistic message. */
export type Attached = Attachment & { id: string; url: string; /** Image number, matching its `[Image #n]` marker in the text. */ n?: number }

export type Approval = {
  id: string
  toolName: string
  input: Record<string, unknown>
  title?: string
  description?: string
  canAlways: boolean
  /** Present when the agent asks the user something instead of asking for permission. */
  questions?: Question[]
}

export type Question = {
  id: string
  header: string
  question: string
  options: { label: string; description: string }[]
  multiSelect: boolean
  allowOther: boolean
  secret?: boolean
}

/**
 * One shared WebSocket. Reconnects with backoff and re-subscribes to every
 * session that still has listeners, so a server restart heals itself.
 */
let socket: WebSocket | null = null
let opened: Promise<WebSocket> | null = null
let retry = 0
const listeners = new Set<Listener>()
const appListeners = new Set<(event: AppEvent) => void>()
const APP_EVENTS = new Set<string>(['schedules', 'todos', 'workspace', 'queue', 'whatsapp'])
/** sessionId → provider and listener count, replayed after a reconnect. */
const subscriptions = new Map<string, { provider: Provider; count: number }>()

// Connection state for the UI; starts optimistic so the first paint shows no warning.
let connected = true
const connectionListeners = new Set<() => void>()
function setConnected(v: boolean) {
  if (connected === v) return
  connected = v
  connectionListeners.forEach((l) => l())
}

export function useConnected() {
  return useSyncExternalStore(
    (l) => (connectionListeners.add(l), () => void connectionListeners.delete(l)),
    () => connected,
  )
}

function connect(): Promise<WebSocket> {
  opened ??= bootstrap()
    .catch(() => undefined)
    .then(
      () =>
        new Promise<WebSocket>((resolve) => {
          const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`)
          ws.onopen = () => {
            retry = 0
            socket = ws
            setConnected(true)
            for (const [id, s] of subscriptions) ws.send(JSON.stringify({ type: 'subscribe', sessionId: id, provider: s.provider }))
            resolve(ws)
          }
          ws.onmessage = (e) => {
            const event = JSON.parse(String(e.data)) as ServerEvent | AppEvent
            if (APP_EVENTS.has(event.type)) appListeners.forEach((l) => l(event as AppEvent))
            else listeners.forEach((l) => l(event as ServerEvent))
          }
          ws.onclose = () => {
            socket = null
            opened = null
            setConnected(false)
            const delay = Math.min(10_000, 500 * 2 ** retry++)
            setTimeout(() => void connect(), delay)
          }
        }),
    )
  return opened
}

export async function send(message: Record<string, unknown>) {
  const ws = socket ?? (await connect())
  ws.send(JSON.stringify(message))
}

export function listen(listener: Listener) {
  void connect()
  listeners.add(listener)
  return () => void listeners.delete(listener)
}

/** Hears app-wide events, which every socket gets without subscribing. */
export function listenApp(listener: (event: AppEvent) => void) {
  void connect()
  appListeners.add(listener)
  return () => void appListeners.delete(listener)
}

export function subscribe(sessionId: string, provider: Provider) {
  const count = subscriptions.get(sessionId)?.count ?? 0
  subscriptions.set(sessionId, { provider, count: count + 1 })
  if (count === 0) void send({ type: 'subscribe', sessionId, provider })
  return () => {
    const left = (subscriptions.get(sessionId)?.count ?? 1) - 1
    if (left > 0) return void subscriptions.set(sessionId, { provider, count: left })
    subscriptions.delete(sessionId)
    void send({ type: 'unsubscribe', sessionId, provider })
  }
}
