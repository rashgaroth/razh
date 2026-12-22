import { expect, test } from 'bun:test'
import { chmodSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { signingIn, startLogin } from '../../tools/login'

/** A stand-in for `claude` that runs the given shell body. */
function fakeClaude(body: string) {
  const dir = mkdtempSync(join(tmpdir(), 'razh-login-'))
  const bin = join(dir, 'claude')
  writeFileSync(bin, `#!/bin/sh\n${body}\n`)
  chmodSync(bin, 0o755)
  return { bin, dir }
}

test('a login that fails at once throws the CLI reason', async () => {
  const { bin, dir } = fakeClaude('echo \'No MCP server named "x".\' >&2; exit 1')
  await expect(startLogin('x', dir, () => {}, bin)).rejects.toThrow('No MCP server named "x".')
  expect(signingIn()).not.toContain('x')
})

test('a login still waiting on the browser is listed until it succeeds', async () => {
  const { bin, dir } = fakeClaude('sleep 4; exit 0')
  let done = false
  await startLogin('slow', dir, () => (done = true), bin)
  expect(signingIn()).toContain('slow')
  await Bun.sleep(1500)
  expect(done).toBe(true)
  expect(signingIn()).not.toContain('slow')
}, 10_000)
