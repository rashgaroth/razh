import {
  getSessionInfo,
  type HookInput,
  type HookJSONOutput,
  type McpSdkServerConfigWithInstance,
  type PermissionMode,
  type PermissionResult,
  type PermissionUpdate,
  type Query,
  type SDKMessage,
  type SDKUserMessage,
  type SlashCommand,
} from '@anthropic-ai/claude-agent-sdk'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Verdict } from '../agents/reach'
import { APP_DIR } from '../core/guard'
import { query } from './query'
import { slimBlock, type Block } from './sessions'
import { applyTask, keepRunning, type SubAgent } from './subagents'

/**
 * One live Agent SDK `query()` per session, fed by a push queue so the
 * session stays open across turns. Events fan out to WebSocket subscribers
 * through `publish(sessionId, event)`.
 */

export type RunStatus = 'running' | 'waiting' | 'idle' | 'error'

/** A question the agent asks, answered by picking options or typing (Claude's AskUserQuestion, Codex's requestUserInput). */
export type Question = {
  id: string
  header: string
  question: string
  options: { label: string; description: string }[]
  multiSelect: boolean
  /** Free-text answer allowed; always true when there are no options. */
  allowOther: boolean
  secret?: boolean
}

export type Approval = {
  id: string
  toolName: string
  input: Record<string, unknown>
  title?: string
  description?: string
  canAlways: boolean
  /** Present when this is a question for the user rather than a permission request. */
  questions?: Question[]
}

export type ServerEvent =
  | {
      type: 'status'
      sessionId: string
      status: RunStatus
      error?: string
      /** Codex's error code for a failed turn, when it gave one. */
      errorCode?: string
      permissionMode?: PermissionMode
      /** While in plan mode: the mode the session returns to once the plan is approved. */
      afterPlan?: PermissionMode
    }
  | { type: 'message'; sessionId: string; message: { uuid: string; type: 'user' | 'assistant'; model?: string; content: Block[] } }
  | { type: 'delta'; sessionId: string; text: string }
  /** What the agent is doing right now, for the working indicator: thinking, running a tool, or writing its reply. */
  | {
      type: 'phase'
      sessionId: string
      phase: 'thinking' | 'tool' | 'writing' | 'retrying'
      tool?: string
      /** An API call failed and will be retried: which try is next, of how many, and whether no answer came at all (connection). */ retry?: { attempt: number; max: number; network: boolean }
      /** When the turn started (ms), on replays. */
      since?: number
    }
  | { type: 'approval'; sessionId: string; approval: Approval }
  | { type: 'approval-done'; sessionId: string; id: string }
  /** `result` is the turn's final reply text, when the turn succeeded; `tokens` its input, output and cache-write tokens. */
  | { type: 'turn-end'; sessionId: string; costUsd?: number; tokens?: number; isError: boolean; result?: string }
  /** Remote Control on this run: the claude.ai link a phone opens, or no url once it is off. */
  | { type: 'remote'; sessionId: string; url?: string }
  /**
   * Claude Code compacting the conversation (`/compact` or automatic): `running` from its start (`since`),
   * then `done` with the token counts before and after, or `failed`. The CLI reports no progress in between.
   */
  | {
      type: 'compact'
      sessionId: string
      state: 'running' | 'done' | 'failed'
      since?: number
      trigger?: 'manual' | 'auto'
      preTokens?: number
      postTokens?: number
      durationMs?: number
      error?: string
    }
  /** `/clear` (from here or a phone) moved the run to a new session id; the view follows it there. */
  | { type: 'moved'; sessionId: string; to: string }
  /** The subagents of the run's latest turn (and any still running from before), whole on every change. */
  | { type: 'agents'; sessionId: string; agents: SubAgent[] }

export type Decision = {
  id: string
  decision: 'allow' | 'always' | 'deny'
  message?: string
  /** Question id → chosen labels or typed text. */
  answers?: Record<string, string[]>
}

/**
 * Something sent with a message: an image or a PDF (base64 without the
 * data-URL prefix), or a long paste kept out of the prompt (`text`, plain text).
 */
export type Attachment = { kind: 'image' | 'pdf' | 'text'; name: string; mediaType: string; data: string }

export type SendOptions = {
  attachments?: Attachment[]
  /** Switch the session to this mode before the message is delivered. */
  permissionMode?: PermissionMode
  /** Model for this message and the ones after it: an alias, a full id, or `default`. */
  model?: string
  /** Effort for this message and the ones after it; `''` is the model's default. */
  effort?: Effort | ''
  newSession?: { cwd: string; model?: string; effort?: Effort; permissionMode: PermissionMode }
  /** Started by the scheduler: the run gets no in-process tools, so an unattended run cannot change schedules. Never set from the browser. */
  scheduled?: boolean
  /** Started by the agent queue for a workspace agent. Never set from the browser. */
  agent?: AgentRun
}

/**
 * How a workspace agent's run differs from a chat: only its tools, the
 * project folders as extra working directories, its role in the system
 * prompt, no user settings, and every tool call judged before Dwi is asked.
 */
export type AgentRun = {
  tools: string[]
  dirs: string[]
  append: string
  judge: (tool: string, input: Record<string, unknown>) => Verdict
  maxTurns: number
  /** In-process MCP servers the run gets (a chat lead's team tools); the judge still rules on every call. */
  mcp?: Record<string, McpSdkServerConfigWithInstance>
}

/** Builds the in-process MCP servers a run started here gets, by its session and folder. */
export type RunTools = (sessionId: string, cwd: string) => Record<string, McpSdkServerConfigWithInstance>

export const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'] as const
export type Effort = (typeof EFFORTS)[number]

type Pending = Approval & { resolve: (r: PermissionResult) => void; suggestions?: PermissionUpdate[] }

type Run = {
  /** The session the CLI is on now; `/clear` switches it within the same process. */
  sessionId: string
  q: Query
  push: (m: SDKUserMessage) => void
  close: () => void
  status: RunStatus
  error?: string
  mode: PermissionMode
  /** Launched with `allowDangerouslySkipPermissions`; the CLI takes Bypass only then. */
  canBypass: boolean
  /** What the run was last set to, so a send only changes what differs. */
  model: string
  effort: Effort | ''
  pending: Map<string, Pending>
  idleTimer?: ReturnType<typeof setTimeout>
  /** Set for a workspace agent's run: its policy must see every tool call, whatever mode is picked. Refreshed on every send, so a change to the agent's tools or folders holds from its next turn. */
  agent?: AgentRun
  /** The claude.ai link while Remote Control is on. */
  remote?: string
  /** When a compaction started, while one runs. */
  compacting?: number
  /** Started by the scheduler: it ends as soon as its turn does, and a message typed into the session later resumes it. */
  scheduled?: boolean
  /** Subagents of the latest turn, for the chat's agent tabs. */
  agents: SubAgent[]
}

/**
 * `enableRemoteControl` ships in the SDK's runtime but not in its public types
 * (0.3.x). It asks the CLI to register a Remote Control bridge for this run.
 */
type RemoteQuery = Query & {
  enableRemoteControl?: (enabled: boolean, name?: string) => Promise<{ session_url?: string; connect_url?: string } | undefined>
}

/** Tells the agent how to put media in front of the user here; paths are what the app detects. */
const VIEWER_HINT = [
  'This session is viewed in a web app that previews local images, videos, audio and PDFs inline. When you create a media file or want the user to look at one, write its absolute path in your reply.',
  // The app renders ```mermaid blocks as diagrams; the user reads flowcharts best.
  'The app also renders ```mermaid code blocks as diagrams. When you explain a flow, a workflow, a process or a concept with steps (in a discussion, an answer about how something works, or a plan), add one simple Mermaid flowchart next to the prose: `flowchart TD` or `flowchart LR` only (no sequence, class or other diagram types), short node labels, at most about 12 nodes. Skip it for one-step answers and plain code changes.',
].join(' ')

// Idle runs are closed after an hour to free the claude process. A resumed run re-announces every MCP tool and its
// instructions into the transcript (10-20k tokens each time), so the window matches the 1-hour prompt cache instead
// of closing sooner. ponytail: one fixed window; make it a setting if memory from idle processes matters.
const IDLE_MS = 60 * 60_000

/**
 * The mode an agent's run takes for the one picked. Any mode but Plan: Plan
 * would never end, since an agent has no ExitPlanMode, so it runs as Ask. The
 * modes that skip `canUseTool` (Accept edits, Bypass) skip only its asking:
 * what the agent policy denies is denied in a PreToolUse hook, which runs for
 * every call in every mode.
 */
const agentMode = (picked: PermissionMode): PermissionMode => (picked === 'plan' ? 'default' : picked)

/** The PreToolUse answer for an agent's tool call: a deny when its policy denies, else nothing, so the mode decides. */
export function agentGate(agent: AgentRun | undefined, hook: HookInput): HookJSONOutput {
  if (!agent || hook.hook_event_name !== 'PreToolUse') return {}
  const verdict = agent.judge(hook.tool_name, (hook.tool_input ?? {}) as Record<string, unknown>)
  if (verdict.behavior !== 'deny') return {}
  return { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: verdict.message } }
}

const PERMISSION_MODES: readonly string[] = ['default', 'acceptEdits', 'plan', 'bypassPermissions', 'dontAsk', 'auto']

/** Session modes as saved on disk; anything unreadable or unknown is dropped. */
function loadModes(file: string): { modes: Map<string, PermissionMode>; afterPlan: Map<string, PermissionMode> } {
  const read = (v: unknown) =>
    new Map(
      Object.entries(v && typeof v === 'object' ? v : {}).filter((e): e is [string, PermissionMode] => PERMISSION_MODES.includes(e[1] as string)),
    )
  try {
    const v = JSON.parse(readFileSync(file, 'utf8'))
    return { modes: read(v?.modes), afterPlan: read(v?.afterPlan) }
  } catch {
    return { modes: new Map(), afterPlan: new Map() }
  }
}

/** Tools that change files; plan mode keeps asking for these even on the way back to Bypass. */
const EDIT_TOOLS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit'])

export function pushQueue<T>() {
  const items: T[] = []
  let wake: (() => void) | undefined
  let closed = false
  return {
    push(item: T) {
      items.push(item)
      wake?.()
    },
    close() {
      closed = true
      wake?.()
    },
    async *[Symbol.asyncIterator]() {
      while (true) {
        while (items.length) yield items.shift()!
        if (closed) return
        await new Promise<void>((r) => (wake = r))
        wake = undefined
      }
    },
  }
}

/** Attachments first, then the text, the order the CLI uses for pasted images. */
export function userMessage(text: string, attachments: Attachment[] = []): SDKUserMessage {
  const blocks = attachments.map((a) =>
    a.kind === 'pdf'
      ? { type: 'document' as const, title: a.name, source: { type: 'base64' as const, media_type: 'application/pdf' as const, data: a.data } }
      : a.kind === 'text'
        ? { type: 'document' as const, title: a.name, source: { type: 'text' as const, media_type: 'text/plain' as const, data: a.data } }
        : { type: 'image' as const, source: { type: 'base64' as const, media_type: a.mediaType as 'image/png', data: a.data } },
  )
  return {
    type: 'user',
    message: { role: 'user', content: blocks.length ? [...blocks, ...(text ? [{ type: 'text' as const, text }] : [])] : text },
    parent_tool_use_id: null,
    origin: { kind: 'human' },
  }
}

function claudeQuestions(input: Record<string, unknown>): Question[] {
  const list = Array.isArray(input.questions) ? (input.questions as any[]) : []
  return list.map((q) => ({
    id: String(q.question),
    header: String(q.header ?? ''),
    question: String(q.question),
    options: (Array.isArray(q.options) ? q.options : []).map((o: any) => ({ label: String(o.label), description: String(o.description ?? '') })),
    multiSelect: !!q.multiSelect,
    // The CLI always offers "Other"; so does this app.
    allowOther: true,
  }))
}

export function createRunner(
  publish: (sessionId: string, event: ServerEvent) => void,
  modesFile = join(APP_DIR, 'modes.json'),
  tools?: RunTools,
  /** The agent a resumed session belongs to, so a reply typed into an agent's chat keeps its tools and policy. */
  agentFor: (sessionId: string) => AgentRun | undefined = () => undefined,
) {
  const runs = new Map<string, Run>()
  /** The folder each session last ran in here, for one whose transcript has none to give (see ensureRun). */
  const folders = new Map<string, string>()
  /**
   * `modes`: last mode per session, kept across runs and server restarts, so a
   * session comes back in the mode it was left in. `afterPlan`: the mode to
   * return to when plan mode ends. The CLI has one mode at a time, so plan
   * replaces Bypass; approving the plan puts this one back.
   */
  const { modes, afterPlan } = loadModes(modesFile)
  // ponytail: one entry per session ever switched, never pruned; drop ids that no longer exist if this file grows.
  const saveModes = () => {
    try {
      writeFileSync(modesFile, JSON.stringify({ modes: Object.fromEntries(modes), afterPlan: Object.fromEntries(afterPlan) }), { mode: 0o600 })
    } catch (err) {
      console.error('Could not save session modes:', err)
    }
  }

  function noteMode(sessionId: string, prev: PermissionMode | undefined, next: PermissionMode) {
    if (next === 'plan') {
      if (prev && prev !== 'plan' && !afterPlan.has(sessionId)) afterPlan.set(sessionId, prev)
    } else afterPlan.delete(sessionId)
    modes.set(sessionId, next)
    saveModes()
  }
  const modeFields = (sessionId: string, mode: PermissionMode) => ({
    permissionMode: mode,
    afterPlan: mode === 'plan' ? afterPlan.get(sessionId) : undefined,
  })

  function setStatus(sessionId: string, run: Run, status: RunStatus, error?: string) {
    run.status = status
    run.error = error
    publish(sessionId, { type: 'status', sessionId, status, error, ...modeFields(sessionId, run.mode) })
    clearTimeout(run.idleTimer)
    // A run a phone is attached to stays up while idle; turning Remote Control off re-arms the timer.
    if (status === 'idle' && !run.remote) run.idleTimer = setTimeout(() => stop(sessionId), run.scheduled ? 0 : IDLE_MS)
  }

  /** Ends a running compaction: `done` with what the boundary reports, or `failed`. */
  function compacted(sessionId: string, run: Run, end: Omit<Extract<ServerEvent, { type: 'compact' }>, 'type' | 'sessionId'>) {
    if (run.compacting === undefined) return
    const since = run.compacting
    run.compacting = undefined
    publish(sessionId, { type: 'compact', sessionId, ...end, durationMs: end.durationMs ?? Date.now() - since })
  }

  function forward(sessionId: string, run: Run, msg: SDKMessage) {
    // Subagents report through task messages; their tabs read the rest from their own transcripts.
    if (msg.type === 'system' && msg.subtype.startsWith('task_')) {
      const next = applyTask(run.agents, msg)
      if (next !== run.agents) {
        run.agents = next
        publish(sessionId, { type: 'agents', sessionId, agents: next })
      }
      return
    }
    // Subagent traffic stays out of the main transcript view.
    if ('parent_tool_use_id' in msg && msg.parent_tool_use_id) return

    // Compaction: the CLI says when it starts and how it ended, and the boundary it writes carries the sizes.
    if (msg.type === 'system' && msg.subtype === 'status') {
      if (msg.status === 'compacting' && run.compacting === undefined) {
        run.compacting = Date.now()
        publish(sessionId, { type: 'compact', sessionId, state: 'running', since: run.compacting })
      } else if (msg.status !== 'compacting' && msg.compact_result === 'failed') {
        compacted(sessionId, run, { state: 'failed', error: msg.compact_error })
      }
    }
    if (msg.type === 'system' && msg.subtype === 'compact_boundary') {
      const m = msg.compact_metadata
      compacted(sessionId, run, { state: 'done', trigger: m.trigger, preTokens: m.pre_tokens, postTokens: m.post_tokens, durationMs: m.duration_ms })
      return
    }

    // The CLI reports its mode at start and whenever it changes (e.g. leaving plan mode after approval).
    if (msg.type === 'system' && (msg.subtype === 'init' || msg.subtype === 'status') && msg.permissionMode && msg.permissionMode !== run.mode) {
      // Leaving plan mode returns to the mode from before it, whoever approved the plan. An approval answered on
      // the phone (Remote Control) never passes through `decide`, so the CLI lands on its own pick (auto or default).
      const back = afterPlan.get(sessionId)
      if (run.mode === 'plan' && msg.permissionMode !== 'plan' && back && back !== msg.permissionMode && (back !== 'bypassPermissions' || run.canBypass)) {
        noteMode(sessionId, run.mode, back)
        run.mode = back
        run.q.setPermissionMode(back).catch((err) => console.error('Could not restore the mode after plan mode:', err))
        publish(sessionId, { type: 'status', sessionId, status: run.status, error: run.error, ...modeFields(sessionId, run.mode) })
        return
      }
      noteMode(sessionId, run.mode, msg.permissionMode)
      run.mode = msg.permissionMode
      publish(sessionId, { type: 'status', sessionId, status: run.status, error: run.error, ...modeFields(sessionId, run.mode) })
      return
    }

    // The CLI retries failed API calls on its own (a lost connection, an overloaded API); say so instead of "Thinking".
    if (msg.type === 'system' && msg.subtype === 'api_retry') {
      publish(sessionId, {
        type: 'phase',
        sessionId,
        phase: 'retrying',
        retry: { attempt: msg.attempt, max: msg.max_retries, network: msg.error_status === null },
      })
      return
    }

    // A turn sent from a phone over Remote Control starts without a send here.
    if (run.remote && run.status === 'idle' && (msg.type === 'stream_event' || msg.type === 'assistant')) setStatus(sessionId, run, 'running')

    if (msg.type === 'stream_event') {
      const e = msg.event
      if (e.type === 'content_block_delta' && e.delta.type === 'text_delta') {
        publish(sessionId, { type: 'delta', sessionId, text: e.delta.text })
      }
      // Each block's start says what comes next: thinking, a tool call or the reply.
      if (e.type === 'content_block_start') {
        const b = e.content_block
        if (b.type === 'tool_use' || b.type === 'server_tool_use' || b.type === 'mcp_tool_use') publish(sessionId, { type: 'phase', sessionId, phase: 'tool', tool: b.name })
        else if (b.type === 'text') publish(sessionId, { type: 'phase', sessionId, phase: 'writing' })
        else if (b.type === 'thinking' || b.type === 'redacted_thinking') publish(sessionId, { type: 'phase', sessionId, phase: 'thinking' })
      }
      return
    }
    if (msg.type === 'assistant' || msg.type === 'user') {
      const raw = msg.message.content
      const content = (typeof raw === 'string' ? [{ type: 'text', text: raw }] : (raw as unknown as Block[])).map(slimBlock)
      publish(sessionId, {
        type: 'message',
        sessionId,
        message: {
          uuid: msg.uuid ?? crypto.randomUUID(),
          type: msg.type,
          model: msg.type === 'assistant' ? msg.message.model : undefined,
          content,
        },
      })
      // A tool's result goes back to the model, which thinks about it before its next block.
      if (msg.type === 'user' && content.some((c) => c.type === 'tool_result')) publish(sessionId, { type: 'phase', sessionId, phase: 'thinking' })
      return
    }
    if (msg.type === 'result') {
      // A compaction that never wrote its boundary still ends with the turn.
      compacted(sessionId, run, { state: msg.is_error ? 'failed' : 'done' })
      const u = msg.usage
      publish(sessionId, {
        type: 'turn-end',
        sessionId,
        costUsd: msg.total_cost_usd,
        tokens: u ? u.input_tokens + u.output_tokens + (u.cache_creation_input_tokens ?? 0) : undefined,
        isError: msg.is_error,
        result: msg.subtype === 'success' ? msg.result : undefined,
      })
      setStatus(sessionId, run, 'idle')
    }
  }

  async function start(opts: {
    sessionId: string
    resume: boolean
    cwd: string
    model?: string
    effort?: Effort
    permissionMode: PermissionMode
    scheduled?: boolean
    agent?: AgentRun
  }) {
    const input = pushQueue<SDKUserMessage>()
    const pending = new Map<string, Pending>()
    const { sessionId, agent } = opts
    folders.set(sessionId, opts.cwd)
    if (agent) opts = { ...opts, permissionMode: agentMode(opts.permissionMode) }
    noteMode(sessionId, modes.get(sessionId), opts.permissionMode)
    // Launched with the flag when Bypass is the mode now or the one plan mode returns to.
    const canBypass = opts.permissionMode === 'bypassPermissions' || afterPlan.get(sessionId) === 'bypassPermissions'
    const mcpServers = !opts.scheduled && !agent && tools ? tools(sessionId, opts.cwd) : undefined

    const q = query({
      prompt: input,
      options: {
        cwd: opts.cwd,
        model: opts.model,
        effort: opts.effort,
        permissionMode: opts.permissionMode,
        allowDangerouslySkipPermissions: canBypass,
        systemPrompt: { type: 'preset', preset: 'claude_code', append: agent ? `${VIEWER_HINT}\n\n${agent.append}` : VIEWER_HINT },
        includePartialMessages: true,
        // A line on what each subagent is doing, for its tab; nobody watches a schedule's or an agent's run.
        ...(!opts.scheduled && !agent && { agentProgressSummaries: true }),
        ...(mcpServers && { mcpServers, allowedTools: ['mcp__scheduler__list_schedules', 'mcp__todos__add_todos', 'mcp__todos__list_todos', 'mcp__todos__complete_todo'] }),
        // User settings are left out so their allow rules cannot wave a merge or a deploy past the agent policy, and
        // no MCP server or claude.ai connector is loaded: the policy would deny them anyway, after they cost context.
        ...(agent && {
          tools: [...agent.tools.filter((t) => !t.startsWith('mcp__')), 'TodoWrite'],
          ...(agent.mcp && { mcpServers: agent.mcp }),
          additionalDirectories: agent.dirs,
          settingSources: ['project' as const],
          strictMcpConfig: true,
          settings: { disableClaudeAiConnectors: true },
          maxTurns: agent.maxTurns,
          // The policy's denials hold in every mode; Bypass and Accept edits only stop it from asking.
          hooks: { PreToolUse: [{ hooks: [async (hook: HookInput) => agentGate(run.agent, hook)] }] },
        }),
        ...(opts.resume ? { resume: sessionId } : { sessionId }),
        canUseTool: (toolName, toolInput, { signal, suggestions, title, description: asked }) => {
          const ask = toolName === 'AskUserQuestion'
          let description = asked
          if (run.agent) {
            const verdict = run.agent.judge(toolName, toolInput)
            if (verdict.behavior === 'allow') return Promise.resolve({ behavior: 'allow', updatedInput: toolInput })
            if (verdict.behavior === 'deny') return Promise.resolve({ behavior: 'deny', message: verdict.message })
            description = verdict.reason
          }
          // Plan mode asks for every tool. Planning on the way back to Bypass keeps Bypass's promise for everything but
          // edits (plan mode changes nothing), the plan approval and questions, which still come to the user.
          // An agent's "ask" reaches Dwi in any mode that asks.
          if (
            !run.agent &&
            run.mode === 'plan' &&
            afterPlan.get(run.sessionId) === 'bypassPermissions' &&
            !ask &&
            toolName !== 'ExitPlanMode' &&
            !EDIT_TOOLS.has(toolName)
          ) {
            return Promise.resolve({ behavior: 'allow', updatedInput: toolInput })
          }
          return new Promise<PermissionResult>((resolve) => {
            const approval: Approval = {
              id: crypto.randomUUID(),
              toolName,
              input: toolInput,
              title: ask ? 'Claude has a question' : title,
              description: ask ? undefined : description,
              canAlways: !ask && !agent && !!suggestions?.length,
              questions: ask ? claudeQuestions(toolInput) : undefined,
            }
            pending.set(approval.id, { ...approval, resolve, suggestions })
            setStatus(run.sessionId, run, 'waiting')
            publish(run.sessionId, { type: 'approval', sessionId: run.sessionId, approval })
            signal.addEventListener('abort', () => {
              if (!pending.delete(approval.id)) return
              publish(run.sessionId, { type: 'approval-done', sessionId: run.sessionId, id: approval.id })
              resolve({ behavior: 'deny', message: 'Aborted' })
            })
          })
        },
      },
    })

    const run: Run = {
      sessionId,
      q,
      push: input.push,
      close: input.close,
      status: 'running',
      mode: opts.permissionMode,
      canBypass,
      agent,
      model: opts.model ?? 'default',
      effort: opts.effort ?? '',
      pending,
      scheduled: opts.scheduled,
      agents: [],
    }
    runs.set(sessionId, run)

    ;(async () => {
      try {
        for await (const msg of q) {
          if (msg.type === 'system' && msg.subtype === 'init' && msg.session_id !== run.sessionId) moveRun(run, msg.session_id)
          forward(run.sessionId, run, msg)
        }
        // A run stopped on purpose (or replaced by a restart) has nothing more to report.
        // A run that ends mid-compaction (stopped, replaced) never finishes it.
        compacted(run.sessionId, run, { state: 'failed', error: 'The run ended before compacting finished.' })
        if (runs.get(run.sessionId) !== run) return
        runs.delete(run.sessionId)
        remoteGone(run.sessionId, run)
        setStatus(run.sessionId, run, 'idle')
      } catch (err) {
        compacted(run.sessionId, run, { state: 'failed', error: err instanceof Error ? err.message : String(err) })
        if (runs.get(run.sessionId) !== run) return
        runs.delete(run.sessionId)
        remoteGone(run.sessionId, run)
        setStatus(run.sessionId, run, 'error', err instanceof Error ? err.message : String(err))
      }
    })()

    return run
  }

  /**
   * Follows the CLI to a new session id. `/clear`, typed here or on a phone over
   * Remote Control, starts a new session in the same process (and the Remote
   * Control link moves with it). The old id goes idle and its view is told
   * where the conversation went.
   */
  function moveRun(run: Run, to: string) {
    const from = run.sessionId
    if (runs.get(from) === run) runs.delete(from)
    runs.set(to, run)
    const cwd = folders.get(from)
    if (cwd) folders.set(to, cwd)
    run.sessionId = to
    const back = afterPlan.get(from)
    if (back) afterPlan.set(to, back)
    noteMode(to, modes.get(to), run.mode)
    publish(from, { type: 'status', sessionId: from, status: 'idle', ...modeFields(from, run.mode) })
    publish(from, { type: 'moved', sessionId: from, to })
    setStatus(to, run, run.status, run.error)
    if (run.remote) publish(to, { type: 'remote', sessionId: to, url: run.remote })
  }

  /**
   * The live run of a session, starting one when there is none. A transcript
   * that holds a conversation is resumed, whether or not the caller sent
   * `newSession`. Otherwise the id starts afresh in `newSession`'s folder or the
   * one this server last knew for it: a reset session has no transcript, or one
   * holding only the notifications its old run wrote while it shut down, and
   * neither has a folder in it.
   */
  async function ensureRun(sessionId: string, newSession?: SendOptions['newSession'], pick: Pick<SendOptions, 'model' | 'effort' | 'scheduled' | 'agent'> = {}) {
    const run = runs.get(sessionId)
    if (run) return run
    // A pick made in the composer wins over the one the session was created with; `default` and `''` leave it to the CLI.
    const model = pick.model !== undefined ? (pick.model === 'default' ? undefined : pick.model) : newSession?.model
    const effort = pick.effort !== undefined ? pick.effort || undefined : newSession?.effort
    const common = {
      sessionId,
      model,
      effort,
      permissionMode: modes.get(sessionId) ?? newSession?.permissionMode ?? 'default',
      scheduled: pick.scheduled,
      // Reset starts the same id afresh from the browser, which never names an agent; the session stays the agent's.
      agent: pick.agent ?? agentFor(sessionId),
    }
    const info = await getSessionInfo(sessionId)
    if (info?.cwd) return start({ ...common, resume: true, cwd: info.cwd })
    const cwd = newSession?.cwd ?? folders.get(sessionId)
    if (!cwd) throw new Error('Session not found.')
    return start({ ...common, resume: false, cwd })
  }

  /** Remembers the folder of a session whose transcript is about to go (Reset), so its next message starts there. */
  function knowFolder(sessionId: string, cwd: string) {
    folders.set(sessionId, cwd)
  }

  /** Moves a live run to the picked model and effort, if either differs from what it runs on. */
  async function applyPick(run: Run, pick: Pick<SendOptions, 'model' | 'effort'>) {
    if (pick.model !== undefined && pick.model !== run.model) {
      await run.q.setModel(pick.model === 'default' ? undefined : pick.model)
      run.model = pick.model
    }
    if (pick.effort !== undefined && pick.effort !== run.effort) {
      await run.q.applyFlagSettings({ effortLevel: pick.effort || null })
      run.effort = pick.effort
    }
  }

  async function applyMode(sessionId: string, run: Run, picked: PermissionMode) {
    const mode = run.agent ? agentMode(picked) : picked
    if (run.mode === mode) return
    await run.q.setPermissionMode(mode)
    noteMode(sessionId, run.mode, mode)
    run.mode = mode
  }

  async function send(sessionId: string, text: string, opts: SendOptions = {}) {
    const fresh = !runs.has(sessionId)
    const run = await ensureRun(sessionId, opts.newSession, opts)
    // A live agent run takes another turn only while the agent may: turned on and within today's budget (agentFor throws).
    if (!fresh && run.agent) run.agent = agentFor(sessionId) ?? run.agent
    await applyPick(run, opts)
    if (opts.permissionMode) await applyMode(sessionId, run, opts.permissionMode)
    // A new prompt closes the last turn's finished agent tabs.
    const agents = keepRunning(run.agents)
    if (agents !== run.agents) {
      run.agents = agents
      publish(sessionId, { type: 'agents', sessionId, agents })
    }
    setStatus(sessionId, run, 'running')
    run.push(userMessage(text, opts.attachments))
  }

  /**
   * Changes the mode without sending anything (a bare `/plan`). With
   * `afterPlan`, plan mode stays on and `mode` becomes the one it returns to.
   */
  async function setMode(sessionId: string, mode: PermissionMode, opts: { afterPlan?: boolean } = {}) {
    const run = runs.get(sessionId)
    const current = run?.mode ?? modes.get(sessionId) ?? 'default'
    // The CLI takes Bypass only when launched with it: a run without the flag ends, and the next message resumes in the right mode.
    const restart = mode === 'bypassPermissions' && run && !run.canBypass
    if (restart && (run.status === 'running' || run.status === 'waiting')) throw new Error('Bypass can be turned on once this turn ends.')

    if (opts.afterPlan) {
      if (current !== 'plan' || mode === 'plan') return
      afterPlan.set(sessionId, mode)
      saveModes()
      if (restart) stop(sessionId)
      const live = runs.get(sessionId)
      publish(sessionId, { type: 'status', sessionId, status: live?.status ?? 'idle', error: live?.error, ...modeFields(sessionId, 'plan') })
      return
    }
    if (!run || restart) {
      if (restart) stop(sessionId)
      // Takes effect when the next run starts.
      noteMode(sessionId, current, mode)
      if (restart) publish(sessionId, { type: 'status', sessionId, status: 'idle', ...modeFields(sessionId, mode) })
      return
    }
    await applyMode(sessionId, run, mode)
    publish(sessionId, { type: 'status', sessionId, status: run.status, error: run.error, ...modeFields(sessionId, run.mode) })
  }

  /** Commands and skills of a live run; undefined when the session has no run. */
  function commands(sessionId: string): Promise<SlashCommand[]> | undefined {
    return runs.get(sessionId)?.q.supportedCommands()
  }

  function decide(sessionId: string, d: Decision) {
    const run = runs.get(sessionId)
    const p = run?.pending.get(d.id)
    if (!run || !p) return
    run.pending.delete(d.id)
    if (p.questions) {
      // AskUserQuestion takes answers keyed by question text; several picks are comma-joined like the CLI does.
      p.resolve(
        d.decision === 'deny'
          ? { behavior: 'deny', message: 'The user dismissed the question without answering.' }
          : {
              behavior: 'allow',
              updatedInput: { ...p.input, answers: Object.fromEntries(p.questions.map((q) => [q.question, (d.answers?.[q.id] ?? []).join(', ')])) },
            },
      )
    } else {
      // Approving a plan returns the session to the mode it had before plan mode (Bypass included), not the CLI's default.
      const back = p.toolName === 'ExitPlanMode' ? afterPlan.get(sessionId) : undefined
      const usable = back && (back !== 'bypassPermissions' || run.canBypass) ? back : undefined
      p.resolve(
        d.decision === 'deny'
          ? { behavior: 'deny', message: d.message?.trim() || 'The user denied this action.' }
          : {
              behavior: 'allow',
              updatedInput: p.input,
              updatedPermissions: usable
                ? [{ type: 'setMode', mode: usable, destination: 'session' }]
                : // An agent's run never keeps a rule: each of its asks comes to Dwi again.
                  d.decision === 'always' && !run.agent
                  ? p.suggestions
                  : undefined,
            },
      )
    }
    publish(sessionId, { type: 'approval-done', sessionId, id: d.id })
    if (run.pending.size === 0) setStatus(sessionId, run, 'running')
  }

  /**
   * Turns Remote Control on or off for a Claude session. On needs a run, so an
   * idle session is resumed first (no turn starts). Returns the claude.ai link.
   */
  async function remoteControl(sessionId: string, enabled: boolean, name?: string) {
    if (!enabled) {
      const run = runs.get(sessionId)
      if (!run?.remote) return undefined
      await (run.q as RemoteQuery).enableRemoteControl?.(false)
      remoteGone(sessionId, run)
      if (run.status === 'idle') setStatus(sessionId, run, 'idle')
      return undefined
    }
    const fresh = !runs.has(sessionId)
    const run = await ensureRun(sessionId)
    // A run resumed only for this has no turn to wait on.
    if (fresh) setStatus(sessionId, run, 'idle')
    if (run.remote) return run.remote
    const enable = (run.q as RemoteQuery).enableRemoteControl
    if (!enable) throw new Error('This Claude Code version cannot start Remote Control from RAZH.')
    const res = await enable.call(run.q, true, name)
    const url = res?.session_url ?? res?.connect_url
    if (!url) throw new Error('Remote Control started without a link.')
    run.remote = url
    clearTimeout(run.idleTimer)
    publish(sessionId, { type: 'remote', sessionId, url })
    return url
  }

  function remoteGone(sessionId: string, run: Run) {
    if (!run.remote) return
    run.remote = undefined
    publish(sessionId, { type: 'remote', sessionId })
  }

  async function interrupt(sessionId: string) {
    await runs.get(sessionId)?.q.interrupt()
  }

  function stop(sessionId: string) {
    const run = runs.get(sessionId)
    if (!run) return
    // Its idle timer would otherwise stop whatever run takes this id next.
    clearTimeout(run.idleTimer)
    run.close()
    run.q.close()
    runs.delete(sessionId)
    remoteGone(sessionId, run)
  }

  /** Current state for a client that just subscribed (e.g. after a reload). */
  function snapshot(sessionId: string): ServerEvent[] {
    const run = runs.get(sessionId)
    if (!run) {
      // A mode picked while no run exists still shows after a reload.
      const mode = modes.get(sessionId)
      return mode ? [{ type: 'status', sessionId, status: 'idle', ...modeFields(sessionId, mode) }] : []
    }
    return [
      { type: 'status', sessionId, status: run.status, error: run.error, ...modeFields(sessionId, run.mode) },
      ...(run.remote ? [{ type: 'remote' as const, sessionId, url: run.remote }] : []),
      ...(run.compacting !== undefined ? [{ type: 'compact' as const, sessionId, state: 'running' as const, since: run.compacting }] : []),
      ...(run.agents.length ? [{ type: 'agents' as const, sessionId, agents: run.agents }] : []),
      ...[...run.pending.values()].map(({ resolve: _r, suggestions: _s, ...approval }) => ({
        type: 'approval' as const,
        sessionId,
        approval,
      })),
    ]
  }

  function statuses() {
    return Object.fromEntries([...runs].map(([id, r]) => [id, r.status]))
  }

  /** What the session list marks per run: a question waiting on the user, plan mode, and a phone attached. */
  function flags() {
    return Object.fromEntries(
      [...runs].map(([id, r]) => [id, { asking: [...r.pending.values()].some((p) => !!p.questions), plan: r.mode === 'plan', remote: !!r.remote }]),
    )
  }

  /** The live run's query, for reading or managing its MCP servers from the MCP & Skills page. */
  function liveQuery(sessionId: string) {
    return runs.get(sessionId)?.q
  }

  /** The mode a session runs in now, or the one its next run starts in. */
  const modeOf = (sessionId: string) => runs.get(sessionId)?.mode ?? modes.get(sessionId)

  return { send, setMode, commands, decide, interrupt, stop, knowFolder, snapshot, statuses, flags, liveQuery, remoteControl, modeOf }
}
