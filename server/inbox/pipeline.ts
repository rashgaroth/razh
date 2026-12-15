import type { SDKUserMessage } from '@anthropic-ai/claude-agent-sdk'
import { tmpdir } from 'node:os'
import type { AgentStore } from '../agents/store'
import { query } from '../claude/query'
import type { ItemStore } from '../workspace/items'
import type { WorkspaceStore } from '../workspace/store'
import type { InboxSource } from './source'
import { mediaTypeOf, type Incoming, type InboxStore } from './store'
import { applyTriage, collapse, parseTriage, triagePrompt } from './triage'

/**
 * The inbox pipeline: sources deliver messages, each lands in the workspaces
 * listening to its chat, and a triage pass sorts a workspace's pending
 * messages in batches. A batch waits a minute after its first message so a
 * burst of complaints is read together, and passes run one at a time.
 */

const TICK_MS = 15_000
/** How long the first pending message waits for others before a pass. */
export const BATCH_DELAY_MS = 60_000
/** Messages one pass reads; more wait for the next. */
export const BATCH_MAX = 20
/** Images one pass sends; past this, messages say they had an image. */
const MAX_PASS_IMAGES = 8
const TIMEOUT_MS = 3 * 60_000

/** The model call: the prompt with its images in, the reply text out. */
export type Classify = (message: SDKUserMessage) => Promise<string>

async function classifyWithClaude(message: SDKUserMessage) {
  const q = query({
    prompt: (async function* () {
      yield message
    })(),
    options: {
      model: 'sonnet',
      tools: [],
      maxTurns: 1,
      settingSources: [],
      strictMcpConfig: true,
      settings: { disableClaudeAiConnectors: true },
      persistSession: false,
      cwd: tmpdir(),
    },
  })
  const timer = setTimeout(() => q.close(), TIMEOUT_MS)
  try {
    for await (const m of q) {
      if (m.type !== 'result') continue
      if (m.subtype !== 'success' || m.is_error) throw new Error(m.subtype === 'success' && m.result ? m.result : 'Claude could not sort the messages.')
      return m.result
    }
    throw new Error('Claude stopped before answering.')
  } finally {
    clearTimeout(timer)
    q.close()
  }
}

type Deps = {
  workspaces: WorkspaceStore
  agents: AgentStore
  items: ItemStore
  inbox: InboxStore
  sources: InboxSource[]
  enqueue: (taskId: string) => void
  notify: (title: string, body: string) => void
  classify?: Classify
  now?: () => number
}

export function createPipeline({ workspaces, agents, items, inbox, sources, enqueue, notify, classify = classifyWithClaude, now = Date.now }: Deps) {
  inbox.recover()
  let busy = false

  /** Files a message under every workspace listening to its chat; a simulated message names its workspace as the chat. */
  function receive(m: Incoming) {
    for (const ws of workspaces.list())
      if (ws.groups.includes(m.chatId) || (m.source === 'simulated' && m.chatId === ws.id)) inbox.add(ws.id, m)
  }

  /** Sorts one batch of a workspace's pending messages. */
  async function pass(workspaceId: string) {
    const ws = workspaces.get(workspaceId)
    const batch = inbox.pending(workspaceId, BATCH_MAX)
    if (!ws || !batch.length) return
    const ids = batch.map((m) => m.id)
    inbox.setState(ids, 'processing')
    try {
      const entries = collapse(batch)
      const team = agents.list(workspaceId).filter((a) => a.enabled)
      const open = items.liveTasks(workspaceId)
      // Each image follows a text line naming the message it belongs to.
      const images = entries
        .flatMap((e) => e.message.images.map((file) => ({ ref: e.ref, file })))
        .slice(0, MAX_PASS_IMAGES)
        .flatMap(({ ref, file }) => {
          const data = inbox.image(file)
          if (!data) return []
          const media_type = mediaTypeOf(file) as 'image/png'
          return [
            { type: 'text' as const, text: `Image from ${ref}:` },
            { type: 'image' as const, source: { type: 'base64' as const, media_type, data: data.toString('base64') } },
          ]
        })
      const prompt = triagePrompt(ws.name, entries, team, open)
      const msg = (content: SDKUserMessage['message']['content']): SDKUserMessage => ({ type: 'user', message: { role: 'user', content }, parent_tool_use_id: null })
      let reply: string
      try {
        reply = await classify(msg([{ type: 'text', text: prompt }, ...images]))
      } catch (err) {
        // One image the API refuses (too large, too many pixels) would fail this batch on every retry; sort it from the text.
        if (!images.length) throw err
        console.error('Inbox triage failed with images, retrying without them:', err)
        reply = await classify(msg([{ type: 'text', text: `${prompt}\n\nThe images could not be sent; judge each message from its text.` }]))
      }
      const left = applyTriage(parseTriage(reply), entries, team, open, {
        workspaceId,
        items,
        inbox,
        enqueue: ws.autoRun ? enqueue : undefined,
        notify,
      })
      inbox.setState(left, 'error')
    } catch (err) {
      console.error('Inbox triage failed:', err)
      // Messages already settled made their task or note; marking them failed would let Retry make it again.
      inbox.setState(ids.filter((id) => inbox.get(id)?.state === 'processing'), 'error')
    }
  }

  // Workspaces asked to sort now; a pass already running picks them up when it finishes.
  const forced = new Set<string>()

  /** Runs passes one after another while any workspace has a batch due (or was asked to sort now). */
  async function drain(force?: string) {
    if (force) forced.add(force)
    if (busy) return
    busy = true
    try {
      for (let guard = 0; guard < 50; guard++) {
        const due = inbox.waiting().find((w) => forced.has(w.workspace_id) || w.n >= BATCH_MAX || now() - w.first >= BATCH_DELAY_MS)
        if (!due) return
        forced.delete(due.workspace_id)
        await pass(due.workspace_id)
      }
    } finally {
      busy = false
    }
  }

  return {
    receive,
    /** Starts the sources and the batch clock; returns a stop function. */
    async start() {
      await Promise.all(sources.map((s) => s.start(receive).catch((err) => console.error(`Inbox source ${s.kind} did not start:`, err))))
      const timer = setInterval(() => void drain(), TICK_MS)
      return async () => {
        clearInterval(timer)
        await Promise.all(sources.map((s) => s.stop()))
      }
    },
    /** Sorts a workspace's pending messages now instead of waiting for the batch. */
    processNow: (workspaceId: string) => drain(workspaceId),
    drain,
    busy: () => busy,
  }
}

export type Pipeline = ReturnType<typeof createPipeline>
