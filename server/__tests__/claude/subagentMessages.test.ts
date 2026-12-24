import { afterAll, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// The SDK reads transcripts under CLAUDE_CONFIG_DIR, so the test points it at a temp folder, never the real ~/.claude.
const config = mkdtempSync(join(tmpdir(), 'razh-subagent-'))
const before = process.env.CLAUDE_CONFIG_DIR
process.env.CLAUDE_CONFIG_DIR = config
afterAll(() => {
  if (before === undefined) delete process.env.CLAUDE_CONFIG_DIR
  else process.env.CLAUDE_CONFIG_DIR = before
})
const { readSubagentMessages } = await import('../../claude/sessions')

test("a subagent's transcript reads like a chat, blocks slimmed", async () => {
  const sessionId = '44444444-4444-4444-8444-444444444444'
  const cwd = '/work/app'
  const dir = join(config, 'projects', cwd.replace(/[/.]/g, '-'), sessionId, 'subagents')
  mkdirSync(dir, { recursive: true })
  const row = (type: string, uuid: string, parentUuid: string | null, message: object) =>
    JSON.stringify({ type, uuid, parentUuid, sessionId, agentId: 'a1', isSidechain: true, cwd, timestamp: '2026-12-24T00:00:00.000Z', message })
  // The SDK finds a subagent through its session, so the session's own transcript is there too.
  writeFileSync(
    join(config, 'projects', cwd.replace(/[/.]/g, '-'), `${sessionId}.jsonl`),
    JSON.stringify({ type: 'user', uuid: 'x0', parentUuid: null, sessionId, cwd, timestamp: '2026-12-24T00:00:00.000Z', message: { role: 'user', content: 'Plan it' } }) + '\n',
  )
  writeFileSync(
    join(dir, 'agent-a1.jsonl'),
    [
      row('user', 'u1', null, { role: 'user', content: 'Read a.txt' }),
      row('assistant', 'm1', 'u1', { role: 'assistant', model: 'claude-haiku', content: [{ type: 'thinking', thinking: 'ok', signature: 'x'.repeat(50) }, { type: 'text', text: 'It says alpha.' }] }),
    ].join('\n') + '\n',
  )
  const list = await readSubagentMessages(sessionId, 'a1', cwd)
  expect(list.map((m) => [m.type, m.content.map((b) => b.type)])).toEqual([
    ['user', ['text']],
    ['assistant', ['thinking', 'text']],
  ])
  expect(list[1].content[0]).toEqual({ type: 'thinking', thinking: 'ok' })
})
