import { expect, mock, test } from 'bun:test'
import * as sdk from '@anthropic-ai/claude-agent-sdk'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// A CLI whose model enters plan mode, and whose plan is then approved outside the app (on the phone over Remote
// Control), which leaves it in auto mode. It records every mode it is told to switch to.
const switched: string[] = []
mock.module('@anthropic-ai/claude-agent-sdk', () => ({
  ...sdk,
  query: ({ prompt }: { prompt: AsyncIterable<unknown> }) => {
    const input = prompt[Symbol.asyncIterator]()
    const script = [
      { type: 'system', subtype: 'status', status: null, permissionMode: 'plan' },
      { type: 'system', subtype: 'status', status: null, permissionMode: 'auto' },
      { type: 'result', subtype: 'success', is_error: false, result: 'Done.', total_cost_usd: 0 },
    ]
    let started = false
    let end: (v: IteratorResult<unknown>) => void = () => {}
    return {
      close: () => end({ done: true, value: undefined }),
      setPermissionMode: async (mode: string) => void switched.push(mode),
      [Symbol.asyncIterator]: () => ({
        next: async () => {
          if (!started) {
            await input.next()
            started = true
          }
          const value = script.shift()
          return value ? { done: false, value } : new Promise((r) => (end = r))
        },
      }),
    }
  },
}))
const { createRunner } = await import('../../claude/runner')

const id = '33333333-3333-4333-8333-333333333333'
const settle = () => new Promise((r) => setTimeout(r, 20))

test('a plan approved outside the app still returns the session to the mode it had before plan mode', async () => {
  const modesFile = join(mkdtempSync(join(tmpdir(), 'razh-plan-return-')), 'modes.json')
  const seen: string[] = []
  const runner = createRunner((_, e) => e.type === 'status' && e.permissionMode && seen.push(e.permissionMode), modesFile)
  await runner.send(id, 'Plan the refactor', { newSession: { cwd: '/work/app', permissionMode: 'bypassPermissions' } })
  await settle()
  expect(switched).toEqual(['bypassPermissions'])
  expect(seen.at(-1)).toBe('bypassPermissions')
  expect(seen).not.toContain('auto')
  expect(runner.modeOf(id)).toBe('bypassPermissions')
  expect(JSON.parse(readFileSync(modesFile, 'utf8')).modes[id]).toBe('bypassPermissions')
  runner.stop(id)
})
