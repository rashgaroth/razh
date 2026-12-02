import { expect, test } from 'bun:test'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createCodexRpc } from '../../codex/rpc'

// A tiny stand-in for `codex app-server`: answers initialize, echoes, sends a
// notification, asks the client one question, and can crash on request.
const STUB = `
const rl = require('readline').createInterface({ input: process.stdin })
const send = (m) => process.stdout.write(JSON.stringify(m) + '\\n')
rl.on('line', (line) => {
  const m = JSON.parse(line)
  if (m.method === 'initialize') return send({ id: m.id, result: { ok: true } })
  if (m.method === 'echo') { send({ method: 'note/sent', params: { n: m.params.n } }); return send({ id: m.id, result: m.params }) }
  if (m.method === 'ask') return send({ id: 900, method: 'item/x/requestApproval', params: { what: 'rm' } })
  if (m.id === 900) return send({ method: 'note/answer', params: m.result })
  if (m.method === 'fail') return send({ id: m.id, error: { code: -32602, message: 'bad params' } })
  if (m.method === 'die') process.exit(3)
})
`

function stub() {
  const dir = mkdtempSync(join(tmpdir(), 'razh-rpc-'))
  const file = join(dir, 'stub.cjs')
  writeFileSync(file, STUB)
  return createCodexRpc(['node', file])
}

test('requests, notifications, server requests and errors', async () => {
  const rpc = stub()
  const notes: [string, any][] = []
  rpc.onNotification((method, params) => notes.push([method, params]))
  rpc.handle('item/x/requestApproval', async (params) => ({ decision: params.what === 'rm' ? 'decline' : 'accept' }))

  expect(await rpc.request('echo', { n: 1 })).toEqual({ n: 1 })
  expect(notes).toContainEqual(['note/sent', { n: 1 }])

  // The stub never answers `ask` itself; it asks us instead, and reports our answer.
  rpc.request('ask').catch(() => {}) // rejected when the child stops below
  await new Promise((r) => setTimeout(r, 100))
  expect(notes).toContainEqual(['note/answer', { decision: 'decline' }])

  await expect(rpc.request('fail')).rejects.toThrow('fail: bad params')
  rpc.stop()
})

test('a crash rejects requests in flight, and the next request restarts the child', async () => {
  const rpc = stub()
  await expect(rpc.request('die')).rejects.toThrow('exited (code 3) during die')
  expect(await rpc.request('echo', { n: 2 })).toEqual({ n: 2 })
  rpc.stop()
})
