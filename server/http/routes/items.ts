import { agentQueue, agents, items, workspaces } from '../../app'
import { DWI, type ItemInput, type ItemStatus } from '../../workspace/items'
import { body, errorMessage, json, type Route } from '../respond'
import { UUID } from '../validate'

/** A workspace's notes and tasks: make, change, remove, and run or stop a task's agent. */

const MAX_TITLE = 160
const MAX_BODY = 20_000
/** Statuses the page may set by hand; the queue owns the rest. */
const SETTABLE: ItemStatus[] = ['open', 'review', 'done']

/** Why an item patch cannot be saved in `workspaceId`, or null. */
function itemError(workspaceId: string, p: Record<string, unknown>): string | null {
  const { kind, title, body: text, assignee, status } = p
  if (kind !== undefined && kind !== 'note' && kind !== 'task') return 'Invalid kind.'
  if (title !== undefined && (typeof title !== 'string' || !title.trim() || title.length > MAX_TITLE)) return `A title is 1 to ${MAX_TITLE} characters.`
  if (text !== undefined && (typeof text !== 'string' || text.length > MAX_BODY)) return 'The text is too long.'
  if (assignee !== undefined && assignee !== null && assignee !== DWI) {
    const agent = typeof assignee === 'string' && UUID.test(assignee) ? agents.get(assignee) : undefined
    if (!agent || agent.workspaceId !== workspaceId) return 'No such agent in this workspace.'
  }
  if (status !== undefined && !SETTABLE.includes(status as ItemStatus)) return 'Invalid status.'
  return null
}

export const itemRoutes: Route = async (req, url) => {
  const { method } = req
  const make = url.pathname.match(/^\/api\/workspaces\/([^/]+)\/items$/)
  if (make && method === 'POST') {
    const wsId = make[1]!
    if (!UUID.test(wsId) || !workspaces.get(wsId)) return json({ error: 'No workspace with this id.' }, 404)
    const raw = await body(req)
    if (!raw) return json({ error: 'Invalid body.' }, 400)
    const error = itemError(wsId, raw) ?? (raw.kind === undefined || raw.title === undefined ? 'An item needs a kind and a title.' : null)
    if (error) return json({ error }, 400)
    const input: ItemInput = {
      kind: raw.kind as ItemInput['kind'],
      title: (raw.title as string).trim(),
      body: typeof raw.body === 'string' ? raw.body : '',
      assignee: (raw.assignee as string | null | undefined) ?? null,
    }
    const item = items.create(wsId, input)
    // A task handed to an agent with `run` starts (or waits in line) right away.
    if (raw.run === true && item.kind === 'task' && item.assignee && item.assignee !== DWI) agentQueue.enqueue(item.id)
    return json(items.get(item.id))
  }

  const m = url.pathname.match(/^\/api\/items\/([^/]+)(?:\/(run|cancel))?$/)
  if (!m || !UUID.test(m[1]!)) return undefined
  const id = m[1]!
  const item = items.get(id)
  if (!item) return json({ error: 'No item with this id.' }, 404)

  if (m[2] === 'run' && method === 'POST') {
    try {
      return json(agentQueue.enqueue(id))
    } catch (err) {
      return json({ error: errorMessage(err) }, 400)
    }
  }
  if (m[2] === 'cancel' && method === 'POST') {
    agentQueue.cancel(id)
    return json(items.get(id))
  }
  if (m[2]) return undefined

  if (method === 'PATCH') {
    const raw = await body(req)
    if (!raw) return json({ error: 'Invalid body.' }, 400)
    const error = itemError(item.workspaceId, raw)
    if (error) return json({ error }, 400)
    const live = item.status === 'running' || item.status === 'waiting'
    if (live && ('assignee' in raw || 'status' in raw)) return json({ error: 'Stop the run before changing who has this task.' }, 409)
    // The queue only follows tasks: a queued or running one turned into a note would be lost to it.
    if ((live || item.status === 'queued') && 'kind' in raw && raw.kind !== item.kind)
      return json({ error: 'Stop the run or take the task out of line before making it a note.' }, 409)
    const patch: Partial<ItemInput> = {}
    if (typeof raw.title === 'string') patch.title = raw.title.trim()
    if (typeof raw.body === 'string') patch.body = raw.body
    if ('assignee' in raw) patch.assignee = raw.assignee as string | null
    if (typeof raw.kind === 'string') patch.kind = raw.kind as ItemInput['kind']
    if (typeof raw.status === 'string') patch.status = raw.status as ItemStatus
    // A task handed to someone else leaves the line.
    if ('assignee' in raw && item.status === 'queued' && !patch.status) patch.status = 'open'
    return json(items.update(id, { ...patch, ...(patch.status === 'done' && { finishedAt: item.finishedAt ?? Date.now() }) }))
  }
  if (method === 'DELETE') {
    agentQueue.cancel(id)
    return json({ ok: items.remove(id) })
  }
  return undefined
}
