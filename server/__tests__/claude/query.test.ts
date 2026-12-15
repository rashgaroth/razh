import { expect, test } from 'bun:test'
import { reapAll, spawnInGroup } from '../../claude/query'

const alive = (pid: number) => {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

/** A stand-in CLI: starts a child that ignores SIGTERM (like a stuck MCP server), prints both pids, then exits or idles. */
async function fakeCli(script: string) {
  const child = spawnInGroup({ command: '/bin/sh', args: ['-c', script], env: process.env, signal: new AbortController().signal })
  const line = await new Promise<string>((resolve) => child.stdout.once('data', (b: Buffer) => resolve(String(b))))
  const [cli, server] = line.trim().split(' ').map(Number)
  return { cli: cli!, server: server! }
}

const STUCK_SERVER = '(trap "" TERM; exec sleep 30) & echo $$ $!'

test('spawnInGroup ends what the CLI left behind once it exits, even a process ignoring SIGTERM', async () => {
  const { server: leftover } = await fakeCli(`${STUCK_SERVER}; sleep 0.2`)
  expect(alive(leftover)).toBe(true)
  await Bun.sleep(2_600)
  expect(alive(leftover)).toBe(false)
}, 5_000)

test('reapAll ends running CLIs together with their servers', async () => {
  const { cli, server } = await fakeCli(`${STUCK_SERVER}; exec sleep 30`)
  await reapAll(300)
  await Bun.sleep(100) // launchd reaps the killed orphan
  expect(alive(cli)).toBe(false)
  expect(alive(server)).toBe(false)
}, 5_000)
