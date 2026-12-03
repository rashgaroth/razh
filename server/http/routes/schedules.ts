import { scheduler, schedules } from '../../app'
import { nextFires } from '../../schedule/due'
import { scheduleError } from '../../schedule/input'
import type { Schedule, ScheduleInput } from '../../schedule/store'
import { body, errorMessage, json, type Route } from '../respond'
import { UUID } from '../validate'

/** The Schedules page: list, create, change, remove and run schedules. */

const FIELDS = ['name', 'prompt', 'cron', 'cwd', 'model', 'effort', 'permissionMode', 'enabled'] as const

/** A schedule with its next three fire times, for the list and the detail pane. */
const withNext = (s: Schedule) => ({ ...s, next: s.enabled ? nextFires(s.cron, Date.now()) : [] })

/** Only the fields a caller may set, with `null` read as "clear it" for the optional ones. */
function pick(raw: Record<string, unknown>) {
  const out: Record<string, unknown> = {}
  for (const k of FIELDS) if (k in raw) out[k] = raw[k] === null && (k === 'model' || k === 'effort') ? undefined : raw[k]
  return out as Partial<ScheduleInput>
}

export const scheduleRoutes: Route = async (req, url) => {
  const { method } = req
  const { pathname } = url
  if (!pathname.startsWith('/api/schedules')) return undefined

  if (method === 'GET' && pathname === '/api/schedules') return json(schedules.list().map(withNext))

  if (method === 'POST' && pathname === '/api/schedules') {
    const raw = await body(req)
    if (!raw) return json({ error: 'Invalid body.' }, 400)
    const input = pick(raw)
    const missing = (['name', 'prompt', 'cron', 'cwd', 'permissionMode'] as const).find((k) => input[k] === undefined)
    if (missing) return json({ error: `Missing ${missing}.` }, 400)
    const error = scheduleError(input)
    if (error) return json({ error }, 400)
    return json(withNext(schedules.create({ ...(input as ScheduleInput), enabled: input.enabled ?? true })))
  }

  const m = pathname.match(/^\/api\/schedules\/([^/]+)(\/run)?$/)
  if (!m || !UUID.test(m[1]!)) return undefined
  const id = m[1]!
  if (!schedules.get(id)) return json({ error: 'No schedule with this id.' }, 404)

  if (method === 'PATCH' && !m[2]) {
    const raw = await body(req)
    if (!raw) return json({ error: 'Invalid body.' }, 400)
    const patch = pick(raw)
    const error = scheduleError(patch)
    if (error) return json({ error }, 400)
    return json(withNext(schedules.update(id, patch)))
  }
  if (method === 'DELETE' && !m[2]) return json({ ok: schedules.remove(id) })
  if (method === 'POST' && m[2]) {
    try {
      return json({ sessionId: (await scheduler.runNow(id)) ?? null })
    } catch (err) {
      return json({ error: errorMessage(err) }, 400)
    }
  }
  return undefined
}
