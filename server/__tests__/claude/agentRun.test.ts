import { expect, mock, test } from 'bun:test'
import * as sdk from '@anthropic-ai/claude-agent-sdk'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { judge } from '../../agents/policy'

// The SDK's query() is replaced so a run's options and permission callback can be inspected without a CLI.
let options: Record<string, any> = {}
mock.module('@anthropic-ai/claude-agent-sdk', () => ({
  ...sdk,
  query: ({ options: o }: { options: Record<string, any> }) => {
    options = o
    return { close() {}, interrupt: async () => {}, async *[Symbol.asyncIterator]() {} }
  },
}))
const { createRunner } = await import('../../claude/runner')

test('an agent run gets only its tools and folders, and its policy decides before Dwi is asked', async () => {
  const events: { type: string; approval?: { description?: string; canAlways: boolean } }[] = []
  const runner = createRunner((_id, e) => void events.push(e as never), join(mkdtempSync(join(tmpdir(), 'razh-agent-')), 'modes.json'), () => {
    throw new Error('agent runs get no in-process tools')
  })
  const reach = { tools: ['Read', 'Edit', 'Bash'], writable: ['/work/web'], readable: ['/work/web', '/ws'], cwd: '/ws' }
  await runner.send('11111111-1111-4111-8111-111111111111', 'Fix it', {
    newSession: { cwd: '/ws', permissionMode: 'default' },
    agent: { tools: ['Read', 'Edit', 'Bash'], dirs: ['/work/web'], append: 'You are Dev.', maxTurns: 5, judge: (t, i) => judge(t, i, reach) },
  })
  expect(options).toMatchObject({
    cwd: '/ws',
    tools: ['Read', 'Edit', 'Bash', 'TodoWrite'],
    additionalDirectories: ['/work/web'],
    settingSources: ['project'],
    strictMcpConfig: true,
    maxTurns: 5,
  })
  expect(options.mcpServers).toBeUndefined()
  expect(options.systemPrompt.append).toEndWith('You are Dev.')

  const signal = new AbortController().signal
  const ask = (tool: string, input: Record<string, unknown>) => options.canUseTool(tool, input, { signal, suggestions: [{ type: 'addRules' }] })
  expect(await ask('Edit', { file_path: '/work/web/a.ts' })).toMatchObject({ behavior: 'allow' })
  expect(await ask('Write', { file_path: '/etc/hosts' })).toMatchObject({ behavior: 'deny' })
  expect(events.some((e) => e.type === 'approval')).toBe(false)

  // A merge waits for Dwi: an approval card with the policy's reason and no "always allow".
  void ask('Bash', { command: 'gh pr merge 3' })
  const card = events.find((e) => e.type === 'approval')!
  expect(card.approval).toMatchObject({ description: 'Merging a pull request needs your approval.', canAlways: false })
  expect(events.some((e) => e.type === 'status' && (e as { status?: string }).status === 'waiting')).toBe(true)
})

test('an agent run never takes a mode that skips its policy', async () => {
  const runner = createRunner(() => {}, join(mkdtempSync(join(tmpdir(), 'razh-agent-')), 'modes.json'))
  const reach = { tools: ['Read'], writable: [], readable: ['/ws'], cwd: '/ws' }
  await runner.send('22222222-2222-4222-8222-222222222222', 'Hi', {
    newSession: { cwd: '/ws', permissionMode: 'bypassPermissions' },
    agent: { tools: ['Read'], dirs: [], append: '', maxTurns: 5, judge: (t, i) => judge(t, i, reach) },
  })
  expect(options).toMatchObject({ permissionMode: 'default', allowDangerouslySkipPermissions: false })
  // Plan, with Bypass to return to, would let every "ask" through; an agent stays in Default.
  await runner.setMode('22222222-2222-4222-8222-222222222222', 'plan')
  await runner.send('33333333-3333-4333-8333-333333333333', 'Hi', {
    newSession: { cwd: '/ws', permissionMode: 'plan' },
    agent: { tools: ['Bash'], dirs: [], append: '', maxTurns: 5, judge: () => ({ behavior: 'ask', reason: 'Merging needs your approval.' }) },
  })
  expect(options.permissionMode).toBe('default')
})

test("a session an agent owns that the browser starts afresh (Reset) still runs as the agent's", async () => {
  const reach = { tools: ['Read'], writable: [], readable: ['/ws'], cwd: '/ws' }
  const run = { tools: ['Read'], dirs: [], append: 'You are Dev.', maxTurns: 5, judge: (t: string, i: Record<string, unknown>) => judge(t, i, reach) }
  const runner = createRunner(() => {}, join(mkdtempSync(join(tmpdir(), 'razh-agent-')), 'modes.json'), undefined, (id) =>
    id === '44444444-4444-4444-8444-444444444444' ? run : undefined,
  )
  await runner.send('44444444-4444-4444-8444-444444444444', 'Again', { newSession: { cwd: '/ws', permissionMode: 'bypassPermissions' } })
  expect(options).toMatchObject({ tools: ['Read', 'TodoWrite'], permissionMode: 'default', allowDangerouslySkipPermissions: false })
})
