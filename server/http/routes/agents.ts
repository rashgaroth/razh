import type { PermissionMode } from '@anthropic-ai/claude-agent-sdk'
import { agentQueue, agentSessions, agents, workspaces } from '../../app'
import { avatarFile, isEmoji, removeAvatar, saveAvatar } from '../../agents/avatar'
import { MAX_CONCURRENCY } from '../../agents/queue'
import { AGENT_TOOLS, DEFAULT_DAILY_TOKENS, PRESETS, type AgentInput } from '../../agents/store'
import type { Effort } from '../../claude/runner'
import { broadcast } from '../../events'
import { body, json, type Route } from '../respond'
import { BASE64, isClaudeEffort, MODEL_NAME, MODES, UUID, validAttachments } from '../validate'

/** Agent definitions of a workspace, and the queue that runs their tasks (concurrency, pause, kill all). */

const MIN_TOKENS = 10_000
const MAX_TOKENS = 200_000_000
const MAX_CHAT = 20_000

/** Why an agent patch cannot be saved for a workspace with `folders`, or null. */
function agentError(folders: string[], p: Record<string, unknown>): string | null {
  const { name, role, prompt, tools, folders: own, model, dailyTokens, enabled } = p
  if (name !== undefined && (typeof name !== 'string' || !name.trim() || name.length > 60)) return 'A name is 1 to 60 characters.'
  if (role !== undefined && (typeof role !== 'string' || role.length > 200)) return 'The role is too long.'
  if (prompt !== undefined && (typeof prompt !== 'string' || prompt.length > 20_000)) return 'The prompt is too long.'
  if (tools !== undefined && (!Array.isArray(tools) || tools.some((t) => !AGENT_TOOLS.includes(t)))) return 'Unknown tool.'
  if (own !== undefined && (!Array.isArray(own) || own.some((f) => typeof f !== 'string' || !folders.includes(f))))
    return 'An agent can only be given folders of its workspace.'
  if (model !== undefined && model !== null && (typeof model !== 'string' || !MODEL_NAME.test(model))) return 'Invalid model.'
  if (dailyTokens !== undefined && (!Number.isInteger(dailyTokens) || (dailyTokens as number) < MIN_TOKENS || (dailyTokens as number) > MAX_TOKENS))
    return `A daily budget is ${MIN_TOKENS.toLocaleString('en')} to ${MAX_TOKENS.toLocaleString('en')} tokens.`
  if (enabled !== undefined && typeof enabled !== 'boolean') return 'Invalid enabled flag.'
  return null
}

const FIELDS = ['name', 'role', 'prompt', 'tools', 'folders', 'model', 'dailyTokens', 'enabled'] as const

function pick(raw: Record<string, unknown>) {
  const out: Record<string, unknown> = {}
  for (const k of FIELDS) if (k in raw) out[k] = k === 'model' && raw[k] === null ? undefined : raw[k]
  return out as Partial<AgentInput>
}

export const agentRoutes: Route = async (req, url) => {
  const { method } = req
  const { pathname } = url

  if (pathname === '/api/queue') {
    if (method === 'GET') return json(agentQueue.state())
    if (method === 'POST') {
      const raw = await body<{ action?: unknown; concurrency?: unknown }>(req)
      if (raw?.action === 'kill') agentQueue.killAll()
      else if (raw?.action === 'resume') agentQueue.resume()
      else if (
        raw?.action === 'concurrency' &&
        Number.isInteger(raw.concurrency) &&
        (raw.concurrency as number) >= 1 &&
        (raw.concurrency as number) <= MAX_CONCURRENCY
      )
        agentQueue.setConcurrency(raw.concurrency as number)
      else return json({ error: 'Invalid queue action.' }, 400)
      broadcast({ type: 'queue' })
      return json(agentQueue.state())
    }
    return undefined
  }

  const make = pathname.match(/^\/api\/workspaces\/([^/]+)\/agents$/)
  if (make && method === 'POST') {
    const ws = UUID.test(make[1]!) ? workspaces.get(make[1]!) : undefined
    if (!ws) return json({ error: 'No workspace with this id.' }, 404)
    const raw = await body(req)
    if (!raw) return json({ error: 'Invalid body.' }, 400)
    const preset = typeof raw.preset === 'string' ? PRESETS[raw.preset as keyof typeof PRESETS] : undefined
    if (raw.preset !== undefined && !preset) return json({ error: 'Unknown preset.' }, 400)
    const input = { ...preset, ...pick(raw) }
    const error = agentError(ws.folders, input) ?? (!input.name ? 'An agent needs a name.' : null)
    if (error) return json({ error }, 400)
    const writes = input.tools?.some((t) => t === 'Edit' || t === 'Write')
    return json(
      agents.create(ws.id, {
        name: input.name!.trim(),
        role: input.role ?? '',
        prompt: input.prompt ?? '',
        tools: input.tools ?? ['Read', 'Grep', 'Glob'],
        // An agent that edits starts with every folder; the user narrows it.
        folders: input.folders ?? (writes ? ws.folders : []),
        model: input.model,
        dailyTokens: input.dailyTokens ?? DEFAULT_DAILY_TOKENS,
        enabled: input.enabled ?? true,
      }),
    )
  }

  const m = pathname.match(/^\/api\/agents\/([^/]+)(\/chat|\/avatar)?$/)
  if (!m || !UUID.test(m[1]!)) return undefined
  const agent = agents.get(m[1]!)
  if (!agent) return json({ error: 'No agent with this id.' }, 404)
  const ws = workspaces.get(agent.workspaceId)!
  const wsDir = workspaces.dir(ws.id)

  // The agent's uploaded picture; an emoji is set with PATCH { avatar }.
  if (m[2] === '/avatar') {
    if (method === 'GET') {
      const file = avatarFile(wsDir, agent.id, agent.avatar)
      if (!file || !(await Bun.file(file).exists())) return json({ error: 'This agent has no picture.' }, 404)
      // The page asks with the avatar's version in the query, so a new upload is a new address.
      return new Response(Bun.file(file), { headers: { 'cache-control': 'private, max-age=31536000, immutable' } })
    }
    if (method === 'PUT') {
      const raw = await body<{ mediaType?: unknown; data?: unknown }>(req)
      if (typeof raw?.mediaType !== 'string' || typeof raw.data !== 'string' || !BASE64.test(raw.data)) return json({ error: 'Send a picture as base64.' }, 400)
      try {
        return json(agents.setAvatar(agent.id, saveAvatar(wsDir, agent.id, raw.mediaType, Buffer.from(raw.data, 'base64'))))
      } catch (err) {
        return json({ error: err instanceof Error ? err.message : 'Could not save the picture.' }, 400)
      }
    }
    return undefined
  }

  // Opens the agent's direct chat with a first message; later messages go through the session socket like any chat.
  if (m[2]) {
    if (method !== 'POST') return undefined
    const raw = await body<{ text?: unknown; attachments?: unknown; permissionMode?: unknown; model?: unknown; effort?: unknown }>(req)
    const text = typeof raw?.text === 'string' ? raw.text.trim() : ''
    const attachments = validAttachments(raw?.attachments, 'claude')
    if (!attachments) return json({ error: 'Attachments are too large or not an image, PDF or pasted text.' }, 400)
    if ((!text && !attachments.length) || text.length > MAX_CHAT) return json({ error: `A message is 1 to ${MAX_CHAT.toLocaleString('en')} characters.` }, 400)
    const { permissionMode, model, effort } = raw ?? {}
    if (permissionMode !== undefined && !MODES.includes(permissionMode as PermissionMode)) return json({ error: 'Invalid permission mode.' }, 400)
    if (model !== undefined && (typeof model !== 'string' || !MODEL_NAME.test(model))) return json({ error: 'Invalid model.' }, 400)
    if (effort !== undefined && effort !== '' && !isClaudeEffort(effort)) return json({ error: 'Invalid effort.' }, 400)
    try {
      const sessionId = await agentSessions.start(agent.id, text, {
        attachments,
        permissionMode: permissionMode as PermissionMode | undefined,
        model,
        effort: (effort || undefined) as Effort | undefined,
      })
      return json({ sessionId })
    } catch (err) {
      return json({ error: err instanceof Error ? err.message : 'Could not start the chat.' }, 409)
    }
  }

  if (method === 'PATCH') {
    const raw = await body(req)
    if (!raw) return json({ error: 'Invalid body.' }, 400)
    const patch = pick(raw)
    const error = agentError(ws.folders, patch) ?? ('avatar' in raw && raw.avatar !== '' && !isEmoji(raw.avatar) ? 'A picture is one emoji.' : null)
    if (error) return json({ error }, 400)
    if (typeof patch.name === 'string') patch.name = patch.name.trim()
    // An emoji, or none, takes the place of an uploaded picture.
    if ('avatar' in raw) {
      removeAvatar(wsDir, agent.id)
      agents.setAvatar(agent.id, raw.avatar as string)
    }
    const updated = agents.update(agent.id, patch)
    // Turning an agent on may free tasks that were waiting for it.
    if (patch.enabled || patch.dailyTokens) agentQueue.pump()
    return json(updated)
  }
  if (method === 'DELETE') {
    agentQueue.dropAgent(agent.id)
    return json({ ok: agents.remove(agent.id) })
  }
  return undefined
}
