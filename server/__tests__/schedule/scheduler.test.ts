import { expect, test } from 'bun:test'
import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { SendOptions } from '../../claude/runner'
import { createScheduler } from '../../schedule/scheduler'
import { createScheduleStore } from '../../schedule/store'

async function setup(opts: { fail?: boolean; folder?: boolean } = {}) {
  const store = createScheduleStore(join(await mkdtemp(join(tmpdir(), 'razh-scheduler-')), 'schedules.json'))
  const sent: { id: string; text: string; opts: SendOptions }[] = []
  const notes: string[] = []
  const live = new Set<string>()
  let clock = new Date('2026-12-02T06:00:00').getTime()
  const scheduler = createScheduler({
    store,
    send: async (id, text, o) => {
      if (opts.fail) throw new Error('No claude binary.')
      sent.push({ id, text, opts: o })
      live.add(id)
    },
    isLive: (id) => live.has(id),
    notify: (title, body) => void notes.push(`${title}: ${body}`),
    now: () => clock,
    folderExists: () => opts.folder ?? true,
  })
  const s = store.create({ name: 'Morning', prompt: 'Say good morning.', cron: '0 7 * * *', cwd: '/tmp', permissionMode: 'bypassPermissions', enabled: true })
  // Created on the fake clock's day, so occurrences count from there.
  s.createdAt = clock
  return { store, scheduler, sent, notes, live, s, setClock: (iso: string) => (clock = new Date(iso).getTime()) }
}

test('a due schedule starts a scheduled session and records its first reply', async () => {
  const { store, scheduler, sent, notes, s, setClock } = await setup()
  scheduler.tick()
  expect(sent).toEqual([])

  setClock('2026-12-02T07:00:05')
  scheduler.tick()
  await Bun.sleep(0)
  expect(sent.length).toBe(1)
  expect(sent[0]!.opts).toEqual({ newSession: { cwd: '/tmp', model: undefined, effort: undefined, permissionMode: 'bypassPermissions' }, scheduled: true })
  const id = sent[0]!.id

  scheduler.observe(id, { type: 'status', sessionId: id, status: 'waiting' })
  expect(store.runOf(id)?.run.status).toBe('waiting')
  scheduler.observe(id, { type: 'turn-end', sessionId: id, costUsd: 0.02, isError: false, result: '  Good\n morning!  ' })
  expect(store.get(s.id)!.runs[0]).toMatchObject({ status: 'done', summary: 'Good morning!' })
  // A later turn is the user talking about the result.
  scheduler.observe(id, { type: 'turn-end', sessionId: id, isError: true, result: 'later' })
  expect(store.get(s.id)!.runs[0]!.summary).toBe('Good morning!')
  expect(notes).toEqual(['Morning: Needs your approval.', 'Morning: Good morning!'])
})

test('a schedule whose last run is still going skips instead of piling up', async () => {
  const { store, scheduler, sent, s } = await setup()
  await scheduler.runNow(s.id)
  await scheduler.runNow(s.id)
  expect(sent.length).toBe(1)
  expect(store.get(s.id)!.runs.map((r) => r.status)).toEqual(['skipped', 'running'])
})

test('a run whose session is gone no longer blocks the next one', async () => {
  const { store, scheduler, sent, live, s } = await setup()
  await scheduler.runNow(s.id)
  live.clear()
  await scheduler.runNow(s.id)
  expect(sent.length).toBe(2)
  expect(store.get(s.id)!.runs.map((r) => r.status)).toEqual(['running', 'error'])
})

test('a failed start or a missing folder ends the run as failed', async () => {
  const failing = await setup({ fail: true })
  await failing.scheduler.runNow(failing.s.id)
  expect(failing.store.get(failing.s.id)!.runs[0]).toMatchObject({ status: 'error', summary: 'No claude binary.' })

  const gone = await setup({ folder: false })
  await gone.scheduler.runNow(gone.s.id)
  expect(gone.sent).toEqual([])
  expect(gone.store.get(gone.s.id)!.runs[0]!.status).toBe('error')
})
