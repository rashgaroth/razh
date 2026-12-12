import type { Approval, Attachment, Decision, Question, RunStatus, ServerEvent } from '../claude/runner'
import { codexCostOf } from '../usage/pricing'
import { pastedBlock } from './pasted'
import type { createCodexRpc } from './rpc'
import { toMessage, unwrapShell } from './threads'

type Rpc = ReturnType<typeof createCodexRpc>

export type Mode = 'default' | 'acceptEdits' | 'plan' | 'bypassPermissions'

/** The app's permission modes expressed as Codex approval policy and sandbox pairs. */
export const CODEX_MODES: Record<Mode, { approvalPolicy: string; sandbox: string }> = {
  default: { approvalPolicy: 'untrusted', sandbox: 'workspace-write' },
  acceptEdits: { approvalPolicy: 'on-request', sandbox: 'workspace-write' },
  plan: { approvalPolicy: 'on-request', sandbox: 'read-only' },
  bypassPermissions: { approvalPolicy: 'never', sandbox: 'danger-full-access' },
}

type Pending = Approval & { resolve: (decision: Decision) => void }

type ThreadRun = {
  rpc: Rpc
  status: RunStatus
  error?: string
  /** Codex's own error code for a failed turn (`unauthorized`, `httpConnectionFailed`, …). */
  errorCode?: string
  turnId?: string
  model?: string
  /** Reasoning effort picked for a new thread; sent with each turn while this run lives. */
  effort?: string
  /** Plan mode uses Codex's plan collaboration mode, the only mode where it may ask the user questions. */
  plan?: boolean
  pending: Map<string, Pending>
  /** Items seen in item/started, so an approval can show what it is about. */
  started: Map<string, any>
  /** Token usage summed over the responses of the current turn. */
  usage: Record<string, number>
  idleTimer?: ReturnType<typeof setTimeout>
}

/**
 * Codex holds an exclusive writer lock on a loaded thread, and only stopping
 * the app-server process releases it. Each running thread therefore gets its
 * own app-server, stopped soon after the thread goes idle so the Codex CLI can
 * resume it.
 */
// ponytail: fixed 2-minute release; make it a setting if resuming here feels slow.
const IDLE_MS = 2 * 60_000

const WRITER_LOCKED = /active writer/i

/** Per-turn overrides for a thread created here; a resumed thread keeps the settings Codex stored for it. */
function turnOptions(run: ThreadRun) {
  const opts: Record<string, unknown> = run.effort ? { effort: run.effort } : {}
  // Experimental: plan mode needs the concrete model name; null instructions mean Codex's built-in plan prompt.
  if (run.plan && run.model) {
    opts.collaborationMode = { mode: 'plan', settings: { model: run.model, reasoning_effort: run.effort ?? null, developer_instructions: null } }
  }
  return opts
}

/** What a started item means for the working indicator. */
/** The variant name of Codex's error info, a string or a one-key object (`{ httpConnectionFailed: {…} }`). */
function errorCode(info: unknown) {
  if (typeof info === 'string') return info
  return info && typeof info === 'object' ? Object.keys(info)[0] : undefined
}

const CONNECTION_CODES = ['httpConnectionFailed', 'responseStreamConnectionFailed', 'responseStreamDisconnected']

/** Codex does not say which try is next, so only whether the connection failed. */
function retryOf(info: unknown) {
  return { attempt: 0, max: 0, network: CONNECTION_CODES.includes(errorCode(info) ?? '') }
}

function codexPhase(item: any): { phase: 'thinking' | 'tool' | 'writing'; tool?: string } | undefined {
  switch (item?.type) {
    case 'reasoning':
      return { phase: 'thinking' }
    case 'agentMessage':
      return { phase: 'writing' }
    case 'commandExecution':
      return { phase: 'tool', tool: 'Bash' }
    case 'fileChange':
      return { phase: 'tool', tool: 'Edit' }
    case 'webSearch':
      return { phase: 'tool', tool: 'WebSearch' }
    case 'mcpToolCall':
      return { phase: 'tool', tool: `mcp__${item.server}__${item.tool}` }
  }
}

export function createCodexRunner(makeRpc: () => Rpc, publish: (sessionId: string, event: ServerEvent) => void) {
  const runs = new Map<string, ThreadRun>()

  function setStatus(threadId: string, run: ThreadRun, status: RunStatus, error?: string, errorCode?: string) {
    run.status = status
    run.error = error
    run.errorCode = errorCode
    publish(threadId, { type: 'status', sessionId: threadId, status, error, errorCode })
    clearTimeout(run.idleTimer)
    if (status === 'idle') run.idleTimer = setTimeout(() => release(threadId), IDLE_MS)
  }

  function release(threadId: string) {
    const run = runs.get(threadId)
    if (!run) return
    clearTimeout(run.idleTimer)
    runs.delete(threadId)
    run.rpc.stop()
  }

  /** Parks a server request until the user answers it in the UI. */
  function ask(threadId: string, approval: Approval) {
    return new Promise<Decision>((resolve) => {
      const run = runs.get(threadId)
      if (!run) return resolve({ id: approval.id, decision: 'deny' })
      run.pending.set(approval.id, { ...approval, resolve })
      setStatus(threadId, run, 'waiting')
      publish(threadId, { type: 'approval', sessionId: threadId, approval })
    })
  }

  const decision = ({ decision: d }: Decision) => (d === 'allow' ? 'accept' : d === 'always' ? 'acceptForSession' : 'decline')

  /** Wires one app-server process to the thread it serves. */
  function attach(rpc: Rpc, getThreadId: () => string | undefined) {
    rpc.onNotification((method, p) => {
      const threadId = getThreadId()
      const run = threadId ? runs.get(threadId) : undefined
      if (!threadId || !run || run.rpc !== rpc) return
      if (method === 'razh/exited') {
        for (const a of run.pending.values()) a.resolve({ id: a.id, decision: 'deny' })
        runs.delete(threadId)
        if (run.status !== 'idle') setStatus(threadId, run, 'error', 'Codex stopped unexpectedly. Send again to restart it.')
        return
      }
      if (p?.threadId !== threadId) return
      switch (method) {
        case 'turn/started':
          run.turnId = p.turn?.id
          run.usage = {}
          if (run.status !== 'waiting') setStatus(threadId, run, 'running')
          return
        // A failed API call Codex will try again: say so instead of "Thinking".
        case 'error':
          if (p.willRetry) publish(threadId, { type: 'phase', sessionId: threadId, phase: 'retrying', retry: retryOf(p.error?.codexErrorInfo) })
          return
        case 'item/agentMessage/delta':
          publish(threadId, { type: 'delta', sessionId: threadId, text: p.delta ?? '' })
          return
        case 'item/started': {
          if (p.item?.id) run.started.set(p.item.id, p.item)
          const phase = codexPhase(p.item)
          if (phase) publish(threadId, { type: 'phase', sessionId: threadId, ...phase })
          return
        }
        case 'item/fileChange/patchUpdated': {
          // The diff can arrive after item/started; keep it for the approval preview.
          const item = run.started.get(p.itemId)
          if (item) item.changes = p.changes
          return
        }
        case 'item/completed': {
          run.started.delete(p.item?.id)
          // The user's own message is shown optimistically by the client.
          if (p.item?.type === 'userMessage') return
          // A finished tool hands back to the model, which reasons about the result.
          if (codexPhase(p.item)?.phase === 'tool') publish(threadId, { type: 'phase', sessionId: threadId, phase: 'thinking' })
          const message = toMessage(p.item)
          if (message) publish(threadId, { type: 'message', sessionId: threadId, message })
          return
        }
        case 'thread/tokenUsage/updated':
          for (const [k, v] of Object.entries(p.tokenUsage?.last ?? {})) if (typeof v === 'number') run.usage[k] = (run.usage[k] ?? 0) + v
          return
        case 'turn/completed': {
          const turn = p.turn ?? {}
          publish(threadId, {
            type: 'turn-end',
            sessionId: threadId,
            costUsd: run.model ? (codexCostOf(run.model, run.usage) ?? undefined) : undefined,
            isError: turn.status === 'failed',
          })
          run.turnId = undefined
          setStatus(threadId, run, turn.status === 'failed' ? 'error' : 'idle', turn.error?.message, errorCode(turn.error?.codexErrorInfo))
          return
        }
      }
    })

    rpc.handle('item/commandExecution/requestApproval', async (p) => {
      const run = runs.get(p.threadId)
      const answer = await ask(p.threadId, {
        id: p.approvalId ?? p.itemId,
        toolName: 'Bash',
        input: { command: unwrapShell(p.command ?? run?.started.get(p.itemId)?.command ?? ''), cwd: p.cwd },
        title: 'Codex wants to run a command',
        description: p.reason ?? undefined,
        canAlways: true,
      })
      return { decision: decision(answer) }
    })

    rpc.handle('item/fileChange/requestApproval', async (p) => {
      const changes = (runs.get(p.threadId)?.started.get(p.itemId)?.changes ?? []) as { path: string; kind?: unknown; diff: string }[]
      const answer = await ask(p.threadId, {
        id: p.itemId,
        toolName: 'Edit',
        // Same shape as history (codex/threads.ts), so the approval card draws the same diff.
        input: {
          file_path: changes.map((c) => c.path).join(', ') || 'files',
          changes: changes.map((c) => ({ path: c.path, kind: (c.kind as { type?: string })?.type ?? c.kind, diff: c.diff })),
          content: changes.map((c) => c.diff).join('\n\n'),
        },
        title: 'Codex wants to change files',
        description: p.reason ?? undefined,
        canAlways: true,
      })
      return { decision: decision(answer) }
    })

    rpc.handle('item/permissions/requestApproval', async (p) => {
      const answer = await ask(p.threadId, {
        id: p.itemId,
        toolName: 'Permissions',
        input: p.permissions ?? {},
        title: 'Codex asks for extra permissions',
        description: p.reason ?? undefined,
        canAlways: true,
      })
      return answer.decision === 'deny'
        ? { permissions: {}, scope: 'turn' }
        : { permissions: p.permissions ?? {}, scope: answer.decision === 'always' ? 'session' : 'turn' }
    })

    rpc.handle('item/tool/requestUserInput', async (p) => {
      const questions: Question[] = ((p.questions ?? []) as any[]).map((q) => ({
        id: String(q.id),
        header: String(q.header ?? ''),
        question: String(q.question ?? ''),
        options: ((q.options ?? []) as any[]).map((o) => ({ label: String(o.label), description: String(o.description ?? '') })),
        multiSelect: false,
        allowOther: !!q.isOther || !q.options?.length,
        secret: !!q.isSecret,
      }))
      const answer = await ask(p.threadId, { id: p.itemId, toolName: 'Question', input: {}, title: 'Codex has a question', canAlways: false, questions })
      if (answer.decision === 'deny') return { answers: {} }
      return { answers: Object.fromEntries(questions.map((q) => [q.id, { answers: answer.answers?.[q.id] ?? [] }])) }
    })
  }

  function newRun(rpc: Rpc): ThreadRun {
    return { rpc, status: 'idle', pending: new Map(), started: new Map(), usage: {} }
  }

  async function ensureLoaded(threadId: string) {
    const existing = runs.get(threadId)
    if (existing) return existing
    const rpc = makeRpc()
    const run = newRun(rpc)
    runs.set(threadId, run)
    attach(rpc, () => threadId)
    try {
      const res: any = await rpc.request('thread/resume', { threadId })
      run.model = res?.model ?? res?.thread?.model
      return run
    } catch (err) {
      release(threadId)
      if (err instanceof Error && WRITER_LOCKED.test(err.message)) {
        throw new Error('This Codex session is open in another Codex window. Close it there, then send again.')
      }
      throw err
    }
  }

  return {
    CODEX_MODES,

    /** Codex assigns thread ids, so new sessions are created before the first prompt. */
    async createThread(opts: { cwd: string; model?: string; effort?: string; mode: Mode }) {
      const rpc = makeRpc()
      let threadId: string | undefined
      attach(rpc, () => threadId)
      try {
        const res: any = await rpc.request('thread/start', { cwd: opts.cwd, model: opts.model ?? null, ...CODEX_MODES[opts.mode] })
        threadId = res.thread.id as string
        const run = newRun(rpc)
        run.model = res.model ?? res.thread.model
        run.effort = opts.effort
        run.plan = opts.mode === 'plan'
        runs.set(threadId, run)
        setStatus(threadId, run, 'idle')
        return threadId
      } catch (err) {
        rpc.stop()
        throw err
      }
    },

    /** `pick` is the model and effort picked in the composer; it moves this turn and the ones after it. */
    async send(threadId: string, text: string, attachments: Attachment[] = [], pick: { model?: string; effort?: string } = {}) {
      const run = await ensureLoaded(threadId)
      // Codex has no document input, so long pastes ride in the prompt, tagged, ahead of the message.
      const prompt = [...attachments.filter((a) => a.kind === 'text').map(pastedBlock), text].filter(Boolean).join('\n\n')
      const input = [
        ...attachments.filter((a) => a.kind === 'image').map((a) => ({ type: 'image', url: `data:${a.mediaType};base64,${a.data}` })),
        ...(prompt ? [{ type: 'text', text: prompt, text_elements: [] }] : []),
      ]
      // A message sent while a turn runs steers that turn, like a queued follow-up.
      if (run.turnId && run.status !== 'idle') {
        await run.rpc.request('turn/steer', { threadId, input, expectedTurnId: run.turnId })
        return
      }
      // A steered turn keeps its settings; the pick rides on the next turn/start, since the composer sends it every time.
      const changes: Record<string, unknown> = {}
      if (pick.model && pick.model !== 'default' && pick.model !== run.model) {
        run.model = pick.model
        changes.model = pick.model
      }
      if (pick.effort !== undefined && (pick.effort || undefined) !== run.effort) {
        run.effort = pick.effort || undefined
        changes.effort = pick.effort || null
      }
      setStatus(threadId, run, 'running')
      const res: any = await run.rpc.request('turn/start', { threadId, input, ...turnOptions(run), ...changes })
      if (res?.turn?.id) run.turnId = res.turn.id
    },

    decide(threadId: string, d: Decision) {
      const run = runs.get(threadId)
      const p = run?.pending.get(d.id)
      if (!run || !p) return
      run.pending.delete(d.id)
      p.resolve(d)
      publish(threadId, { type: 'approval-done', sessionId: threadId, id: d.id })
      if (run.pending.size === 0) setStatus(threadId, run, 'running')
    },

    async interrupt(threadId: string) {
      const run = runs.get(threadId)
      if (run?.turnId) await run.rpc.request('turn/interrupt', { threadId, turnId: run.turnId })
    },

    snapshot(threadId: string): ServerEvent[] {
      const run = runs.get(threadId)
      if (!run) return []
      return [
        { type: 'status', sessionId: threadId, status: run.status, error: run.error, errorCode: run.errorCode },
        ...[...run.pending.values()].map(({ resolve: _r, ...approval }) => ({ type: 'approval' as const, sessionId: threadId, approval })),
      ]
    },

    statuses() {
      return Object.fromEntries([...runs].map(([id, r]) => [id, r.status]))
    },

    /** What the session list marks per run: a question waiting on the user, and plan mode. */
    flags() {
      return Object.fromEntries([...runs].map(([id, r]) => [id, { asking: [...r.pending.values()].some((p) => !!p.questions), plan: !!r.plan }]))
    },

    /** Stops the thread's app-server, releasing Codex's writer lock. */
    release,
  }
}
