import { expect, test } from 'bun:test'
import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createScheduleStore, MAX_RUNS, type ScheduleInput } from '../../schedule/store'

const input: ScheduleInput = { name: 'Morning', prompt: 'Say good morning.', cron: '0 7 * * *', cwd: '/tmp', permissionMode: 'bypassPermissions', enabled: true }

test('schedules persist, update, prune their runs and remove', async () => {
  const file = join(await mkdtemp(join(tmpdir(), 'razh-schedules-')), 'schedules.json')
  let changes = 0
  const store = createScheduleStore(file, () => changes++)
  const s = store.create(input)
  for (let i = 0; i < MAX_RUNS + 5; i++) store.fired(s.id, 1000 + i, { sessionId: `run-${i}`, firedAt: i, status: 'done' })
  expect(store.get(s.id)!.runs.length).toBe(MAX_RUNS)
  expect(store.get(s.id)!.runs[0]!.sessionId).toBe(`run-${MAX_RUNS + 4}`)
  expect(store.get(s.id)!.lastFireAt).toBe(1000 + MAX_RUNS + 4)

  // A manual run leaves the schedule's place alone.
  store.fired(s.id, undefined, { sessionId: 'manual', firedAt: 1, status: 'running' })
  expect(store.get(s.id)!.lastFireAt).toBe(1000 + MAX_RUNS + 4)
  expect(store.patchRun('manual', { status: 'done', summary: 'Hi' })?.id).toBe(s.id)
  expect(store.runOf('manual')?.run.summary).toBe('Hi')
  expect(store.patchRun('unknown', { status: 'done' })).toBeUndefined()

  store.update(s.id, { name: 'Mornings' })
  const again = createScheduleStore(file)
  expect(again.get(s.id)?.name).toBe('Mornings')
  expect(again.remove(s.id)).toBe(true)
  expect(createScheduleStore(file).list()).toEqual([])
  expect(changes).toBeGreaterThan(0)
})

test('turning a paused schedule back on starts from now', async () => {
  const store = createScheduleStore(join(await mkdtemp(join(tmpdir(), 'razh-schedules-')), 'schedules.json'))
  const s = store.create({ ...input, enabled: false })
  const before = Date.now()
  store.update(s.id, { enabled: true })
  expect(store.get(s.id)!.lastFireAt).toBeGreaterThanOrEqual(before)
})

test('run sessions are the runs on record: pruned runs and removed schedules give theirs back to the session list', async () => {
  const store = createScheduleStore(join(await mkdtemp(join(tmpdir(), 'razh-schedules-')), 'schedules.json'))
  const s = store.create(input)
  store.fired(s.id, undefined, { status: 'skipped', firedAt: 1 })
  for (let i = 0; i <= MAX_RUNS; i++) store.fired(s.id, undefined, { sessionId: `run-${i}`, firedAt: i, status: 'done' })
  const runs = store.runSessions()
  expect(runs.size).toBe(MAX_RUNS)
  expect(runs.has(`run-${MAX_RUNS}`)).toBe(true)
  expect(runs.has('run-0')).toBe(false)

  store.remove(s.id)
  expect(store.runSessions().size).toBe(0)
})
