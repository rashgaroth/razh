import type { PermissionMode } from '@anthropic-ai/claude-agent-sdk'
import type { ServerWebSocket, WebSocketHandler } from 'bun'
import { codex, runner, runners } from '../app'
import type { Attachment, Effort, ServerEvent } from '../claude/runner'
import { SAFE_TYPES } from '../core/images'
import { topic, turns } from '../events'
import { errorMessage } from './respond'
import { onTerminalMessage, type TermMessage } from './terminal'
import { isClaudeEffort, isCodexEffort, isDir, isProvider, MODEL_NAME, MODES, UUID, type Provider } from './validate'

/**
 * The live channel: a browser subscribes to sessions, sends turns, answers
 * approvals and switches modes, and drives the session's shell (`terminal.ts`). Runs report back through `publish` in events.ts.
 */

const MB = 1024 * 1024
const MAX_PROMPT = 200_000
const MAX_ATTACHMENTS = 10
/** Decoded size limits: the API's own image limit, a sane PDF size, and a cap per message. */
const MAX_IMAGE = 5 * MB
const MAX_PDF = 10 * MB
const MAX_ATTACHED = 24 * MB
/** Characters in one long paste; well past any log or file worth pasting, short of the payload cap. */
const MAX_PASTE = 500_000
const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/

const isAnswers = (v: unknown) =>
  v === undefined ||
  (typeof v === 'object' &&
    v !== null &&
    Object.keys(v).length <= 10 &&
    Object.values(v).every((a) => Array.isArray(a) && a.length <= 10 && a.every((s) => typeof s === 'string' && s.length <= 10_000)))

/** Checks attachments sent over the socket; returns them typed, or undefined when any is invalid. */
function validAttachments(v: unknown, provider: Provider): Attachment[] | undefined {
  if (v === undefined) return []
  if (!Array.isArray(v) || v.length > MAX_ATTACHMENTS) return undefined
  let total = 0
  for (const a of v) {
    if (typeof a !== 'object' || a === null) return undefined
    const { kind, name, mediaType, data } = a as Record<string, unknown>
    if (typeof name !== 'string' || name.length > 255 || typeof data !== 'string') return undefined
    // A long paste is plain text; images and PDFs are base64.
    if (kind === 'text') {
      if (mediaType !== 'text/plain' || data.length > MAX_PASTE) return undefined
      total += data.length
      continue
    }
    if (!BASE64.test(data)) return undefined
    const bytes = Math.floor((data.length * 3) / 4)
    total += bytes
    if (kind === 'image' && (!SAFE_TYPES.has(mediaType as string) || bytes > MAX_IMAGE)) return undefined
    // Codex takes images only.
    if (kind === 'pdf' && (provider !== 'claude' || mediaType !== 'application/pdf' || bytes > MAX_PDF)) return undefined
    if (kind !== 'image' && kind !== 'pdf') return undefined
  }
  return total > MAX_ATTACHED ? undefined : (v as Attachment[])
}

type ClientMessage = { provider?: Provider } & (
  | { type: 'subscribe' | 'unsubscribe' | 'interrupt'; sessionId: string }
  | { type: 'mode'; sessionId: string; permissionMode: PermissionMode; afterPlan?: boolean }
  | {
      type: 'send'
      sessionId: string
      text: string
      attachments?: unknown
      permissionMode?: PermissionMode
      model?: unknown
      effort?: unknown
      newSession?: { cwd: string; model?: string; effort?: Effort; permissionMode: PermissionMode }
    }
  | { type: 'decide'; sessionId: string; id: string; decision: 'allow' | 'always' | 'deny'; message?: string; answers?: Record<string, string[]> }
)

function reply(ws: ServerWebSocket<undefined>, event: ServerEvent) {
  ws.send(JSON.stringify(event))
}

async function onClientMessage(ws: ServerWebSocket<undefined>, raw: string) {
  let msg: ClientMessage
  try {
    msg = JSON.parse(raw)
  } catch {
    return
  }
  if (typeof msg?.sessionId !== 'string' || !UUID.test(msg.sessionId)) return
  // The Terminal tab's shell belongs to no agent; it only shares the session id.
  if (String(msg.type).startsWith('term-')) return onTerminalMessage(ws, msg as unknown as TermMessage)
  const provider = msg.provider ?? 'claude'
  if (!isProvider(provider)) return
  const { sessionId } = msg
  const active = runners[provider]

  try {
    switch (msg.type) {
      case 'subscribe': {
        ws.subscribe(topic(sessionId))
        for (const e of active.snapshot(sessionId)) reply(ws, e)
        const turn = turns.get(sessionId)
        if (turn) reply(ws, { type: 'phase', sessionId, ...turn })
        return
      }
      case 'unsubscribe':
        ws.unsubscribe(topic(sessionId))
        return
      case 'interrupt':
        await active.interrupt(sessionId)
        return
      case 'decide':
        if (!['allow', 'always', 'deny'].includes(msg.decision) || typeof msg.id !== 'string' || !isAnswers(msg.answers)) return
        active.decide(sessionId, msg)
        return
      case 'mode':
        if (provider !== 'claude' || !MODES.includes(msg.permissionMode)) return
        await runner.setMode(sessionId, msg.permissionMode, { afterPlan: msg.afterPlan === true })
        return
      case 'send': {
        const attachments = validAttachments(msg.attachments, provider)
        if (!attachments) throw new Error('Attachments are too large or not an image, PDF or pasted text.')
        if (typeof msg.text !== 'string' || msg.text.length > MAX_PROMPT || (!msg.text.trim() && !attachments.length)) return
        if (msg.permissionMode !== undefined && !MODES.includes(msg.permissionMode)) return
        // The composer's model and effort: a model name or alias, and an effort level or '' for the default.
        const model = msg.model
        const effort = msg.effort
        if (model !== undefined && (typeof model !== 'string' || !MODEL_NAME.test(model))) throw new Error('Invalid model.')
        if (effort !== undefined && effort !== '' && !(provider === 'codex' ? isCodexEffort(effort) : isClaudeEffort(effort))) throw new Error('Invalid effort.')
        const ns = msg.newSession
        if (
          ns &&
          (typeof ns.cwd !== 'string' ||
            !ns.cwd.startsWith('/') ||
            !isDir(ns.cwd) ||
            !MODES.includes(ns.permissionMode) ||
            (ns.model !== undefined && (typeof ns.model !== 'string' || ns.model.length > 100)) ||
            !isClaudeEffort(ns.effort))
        )
          throw new Error('Invalid new session options.')
        ws.subscribe(topic(sessionId))
        // Codex threads are created up front (POST /api/codex/threads), so only Claude takes newSession here.
        if (provider === 'codex') await codex.send(sessionId, msg.text, attachments, { model, effort: effort as string | undefined })
        else
          await runner.send(sessionId, msg.text, {
            attachments,
            permissionMode: msg.permissionMode,
            model,
            effort: effort as Effort | '' | undefined,
            // Rebuilt field by field: the runner spreads it into the run's start options, and only the scheduler may set `scheduled`.
            newSession: ns && { cwd: ns.cwd, model: ns.model, effort: ns.effort, permissionMode: ns.permissionMode },
          })
        return
      }
    }
  } catch (err) {
    reply(ws, { type: 'status', sessionId, status: 'error', error: errorMessage(err) })
  }
}

export const websocket: WebSocketHandler<undefined> = {
  // Base64 images and PDFs ride in a send message (see MAX_ATTACHED).
  maxPayloadLength: 32 * MB,
  open(ws) {
    ws.subscribe('all')
  },
  message(ws, raw) {
    void onClientMessage(ws, String(raw))
  },
}
