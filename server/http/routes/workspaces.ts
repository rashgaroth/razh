import { agentQueue, agents, guides, inbox, items, pipeline, runner, simulatedInbox, whatsapp, workspaces } from '../../app'
import { listAllSessions, manageSession } from '../../claude/sessions'
import { IMAGE_TYPES, MAX_IMAGE_BYTES, MAX_IMAGES, MAX_TEXT } from '../../inbox/store'
import { DWI } from '../../workspace/items'
import { removeWorkspace } from '../../workspace/remove'
import { AGENT_MODES, MAX_FOLDERS, type AgentMode, type Workspace, type WorkspaceInput } from '../../workspace/store'
import { body, json, type Route } from '../respond'
import { isDir, UUID } from '../validate'

/** Workspaces: list, make, change and remove them, their CLAUDE.md, and their inbox. */

const MAX_NAME = 80
const MAX_DESCRIPTION = 240
const MAX_GUIDE = 100_000

/** Why a workspace patch cannot be saved, or null. Folders are absolute, existing, distinct, one to three. */
export function workspaceError(p: Partial<Record<keyof WorkspaceInput, unknown>>): string | null {
  const { name, description, icon, folders, groups, autoRun, permissionMode } = p
  if (name !== undefined && (typeof name !== 'string' || !name.trim() || name.length > MAX_NAME)) return `A name is 1 to ${MAX_NAME} characters.`
  if (description !== undefined && (typeof description !== 'string' || description.length > MAX_DESCRIPTION))
    return `A description is at most ${MAX_DESCRIPTION} characters.`
  if (icon !== undefined && (typeof icon !== 'string' || !/^[a-z][a-z-]{0,31}$/.test(icon))) return 'Invalid icon.'
  if (folders !== undefined) {
    if (!Array.isArray(folders) || !folders.length || folders.length > MAX_FOLDERS) return `A workspace has 1 to ${MAX_FOLDERS} folders.`
    if (folders.some((f) => typeof f !== 'string' || !f.startsWith('/') || !isDir(f))) return 'Every folder must be an existing absolute path.'
    if (new Set(folders).size !== folders.length) return 'A folder is listed twice.'
  }
  if (groups !== undefined && (!Array.isArray(groups) || groups.length > 20 || groups.some((g) => typeof g !== 'string' || !/^[\w.@-]{1,80}$/.test(g))))
    return 'Invalid WhatsApp groups.'
  if (autoRun !== undefined && typeof autoRun !== 'boolean') return 'Invalid auto-run flag.'
  if (permissionMode !== undefined && !AGENT_MODES.includes(permissionMode as AgentMode)) return 'Invalid permission mode.'
  return null
}

const pick = (raw: Record<string, unknown>) => {
  const out: Partial<WorkspaceInput> = {}
  for (const k of ['name', 'description', 'icon', 'folders', 'groups', 'autoRun', 'permissionMode'] as const)
    if (k in raw) (out as Record<string, unknown>)[k] = raw[k]
  if (typeof out.name === 'string') out.name = out.name.trim()
  if (typeof out.description === 'string') out.description = out.description.trim().replace(/\s+/g, ' ')
  return out
}

/** A workspace as its card shows it: what it is, plus what needs Dwi and what runs right now. */
function card(ws: Workspace) {
  const all = items.list(ws.id)
  return {
    ...ws,
    agents: agents.list(ws.id).length,
    needsYou: all.filter((t) => t.kind === 'task' && (t.status === 'waiting' || t.status === 'review' || (t.assignee === DWI && t.status === 'open'))).length,
    running: all.filter((t) => t.status === 'running' || t.status === 'waiting').length,
    toSort: inbox.list(ws.id).filter((m) => m.state === 'pending' || m.state === 'error').length,
  }
}

/** Everything the workspace page shows, in one response. */
function detail(id: string) {
  const ws = workspaces.get(id)!
  return {
    ...ws,
    dir: workspaces.dir(id),
    guide: workspaces.readGuide(id),
    agents: agents.list(id).map((a) => ({ ...a, usedToday: agentQueue.usedToday(a) })),
    items: items.list(id),
    inbox: inbox.list(id),
  }
}

/** A test message's images: base64 of an allowed type and size. */
function images(raw: unknown) {
  if (raw === undefined) return []
  if (!Array.isArray(raw) || raw.length > MAX_IMAGES) return null
  const out: { mediaType: string; data: Uint8Array }[] = []
  for (const img of raw as { mediaType?: unknown; data?: unknown }[]) {
    if (!IMAGE_TYPES.includes(img?.mediaType as never) || typeof img.data !== 'string') return null
    const data = Buffer.from(img.data, 'base64')
    if (!data.byteLength || data.byteLength > MAX_IMAGE_BYTES) return null
    out.push({ mediaType: img.mediaType as string, data })
  }
  return out
}

export const workspaceRoutes: Route = async (req, url) => {
  const { method } = req
  const { pathname } = url

  const file = pathname.match(/^\/api\/inbox\/image\/([\w-]+\.(?:jpg|png|gif|webp))$/)
  if (method === 'GET' && file) {
    try {
      const data = inbox.image(file[1]!)
      if (!data) return json({ error: 'Not found' }, 404)
      return new Response(data, { headers: { 'content-type': Bun.file(file[1]!).type, 'cache-control': 'private, max-age=86400' } })
    } catch {
      return json({ error: 'Not found' }, 404)
    }
  }

  if (!pathname.startsWith('/api/workspaces')) return undefined
  if (method === 'GET' && pathname === '/api/workspaces') return json(workspaces.list().map(card))

  if (method === 'POST' && pathname === '/api/workspaces') {
    const raw = await body(req)
    if (!raw) return json({ error: 'Invalid body.' }, 400)
    const input = pick(raw)
    if (input.name === undefined || input.folders === undefined) return json({ error: 'A workspace needs a name and folders.' }, 400)
    const error = workspaceError(input)
    if (error) return json({ error }, 400)
    const ws = workspaces.create({ groups: [], autoRun: false, ...(input as Pick<WorkspaceInput, 'name' | 'folders'> & Partial<WorkspaceInput>) })
    void guides.generate(ws.id)
    return json(workspaces.get(ws.id))
  }

  const m = pathname.match(/^\/api\/workspaces\/([^/]+)(?:\/(guide|inbox|inbox\/process|inbox\/retry))?$/)
  if (!m || !UUID.test(m[1]!)) return undefined
  const id = m[1]!
  const sub = m[2]
  const ws = workspaces.get(id)
  if (!ws) return json({ error: 'No workspace with this id.' }, 404)

  if (!sub) {
    if (method === 'GET') return json(detail(id))
    if (method === 'PATCH') {
      const raw = await body(req)
      if (!raw) return json({ error: 'Invalid body.' }, 400)
      const patch = pick(raw)
      const error = workspaceError(patch)
      if (error) return json({ error }, 400)
      const folders = patch.folders && JSON.stringify(patch.folders) !== JSON.stringify(ws.folders)
      workspaces.update(id, patch)
      if (folders) {
        agents.trimFolders(id, patch.folders!)
        void guides.generate(id)
      }
      return json(detail(id))
    }
    if (method === 'DELETE') {
      const done = await removeWorkspace(id, {
        workspaces,
        agents,
        inbox,
        dropWorkspace: agentQueue.dropWorkspace,
        sessionsIn: async (dir) =>
          (await listAllSessions())
            .filter((s) => s.cwd && (s.cwd === dir || s.cwd.startsWith(`${dir}/`)))
            .map((s) => s.sessionId),
        stop: runner.stop,
        deleteSession: (sessionId) => manageSession(sessionId, 'delete'),
        whatsapp,
      })
      return json({ ok: done.removed, ...done })
    }
  }

  if (sub === 'guide') {
    if (method === 'POST') {
      void guides.generate(id)
      return json({ ok: true })
    }
    if (method === 'PUT') {
      const text = (await body<{ text?: unknown }>(req))?.text
      if (typeof text !== 'string' || text.length > MAX_GUIDE) return json({ error: 'Invalid CLAUDE.md.' }, 400)
      // The run writing it now would replace this edit when it finishes.
      if (workspaces.get(id)?.guideState === 'generating') return json({ error: 'CLAUDE.md is being written again. Save once it is done.' }, 409)
      workspaces.writeGuide(id, text)
      return json({ ok: true })
    }
  }

  if (sub === 'inbox' && method === 'POST') {
    const raw = await body<{ text?: unknown; sender?: unknown; images?: unknown }>(req)
    const text = typeof raw?.text === 'string' ? raw.text.trim() : ''
    const imgs = images(raw?.images)
    if (!raw || imgs === null || text.length > MAX_TEXT || (!text && !imgs.length)) return json({ error: 'A test message needs text or an image.' }, 400)
    const sender = typeof raw.sender === 'string' && raw.sender.trim() ? raw.sender.trim().slice(0, 80) : 'Test'
    simulatedInbox.send({ chatId: id, chatName: 'Test messages', sender, text, images: imgs })
    return json({ ok: true })
  }
  if (sub === 'inbox/process' && method === 'POST') {
    void pipeline.processNow(id)
    return json({ ok: true })
  }
  if (sub === 'inbox/retry' && method === 'POST') {
    inbox.retry(id)
    return json({ ok: true })
  }
  return undefined
}
