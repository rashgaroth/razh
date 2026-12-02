import { afterAll, expect, test } from 'bun:test'
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const dir = realpathSync(mkdtempSync(join(tmpdir(), 'razh-dev-')))
afterAll(() => rmSync(dir, { recursive: true, force: true }))

/** Every process under `root` (root included) as `pid stat`. */
function tree(root: number) {
  const rows = Bun.spawnSync(['ps', '-A', '-o', 'pid=,ppid=,stat=']).stdout.toString().trim().split('\n')
  const procs = rows.map((r) => r.trim().split(/\s+/)).map(([pid, ppid, stat]) => ({ pid: Number(pid), ppid: Number(ppid), stat }))
  const found = procs.filter((p) => p.pid === root)
  for (let i = 0; i < found.length; i++) found.push(...procs.filter((p) => p.ppid === found[i].pid))
  return found
}

async function until(check: () => boolean, ms = 5000) {
  for (const end = Date.now() + ms; Date.now() < end; await Bun.sleep(50)) if (check()) return
  throw new Error('timed out')
}

test('restarts leave no zombie children behind', async () => {
  const app = join(dir, 'app.ts')
  const boots = join(dir, 'boots.log')
  writeFileSync(boots, '')
  // Each server starts a child that outlives the next restart, like an Agent SDK CLI.
  writeFileSync(app, `require('node:fs').appendFileSync(${JSON.stringify(boots)}, 'x')\nBun.spawn(['sleep', '1'])\nsetInterval(() => {}, 1e6)\n`)
  const runner = Bun.spawn([process.execPath, join(import.meta.dir, '..', 'dev.ts'), app], { stdout: 'ignore', stderr: 'ignore' })
  try {
    const booted = (n: number) => readFileSync(boots, 'utf8').length >= n
    await until(() => booted(1))
    await Bun.sleep(200) // Let the watcher settle before the first save.
    appendFileSync(app, '// edit 1\n')
    await until(() => booted(2))
    // An atomic save, as Claude's Edit tool and most editors do: only the temp name is reported.
    writeFileSync(`${app}.tmp.1.ab`, readFileSync(app, 'utf8') + '// edit 2\n')
    renameSync(`${app}.tmp.1.ab`, app)
    await until(() => booted(3))
    await Bun.sleep(1500) // Every `sleep 1` child has exited by now.
    expect(tree(runner.pid).filter((p) => p.stat.startsWith('Z'))).toEqual([])
  } finally {
    runner.kill()
    await runner.exited
  }
}, 20_000)

test('a restart waits while the server reports runs in progress', async () => {
  const sub = join(dir, 'busy')
  mkdirSync(sub)
  const app = join(sub, 'app.ts')
  const boots = join(sub, 'boots.log')
  const idle = join(sub, 'idle.flag')
  writeFileSync(boots, '')
  // Stands in for server/index.ts: one run in progress until the flag file exists.
  writeFileSync(
    app,
    `const fs = require('node:fs')\nfs.appendFileSync(${JSON.stringify(boots)}, 'x')\n` +
      `process.on('message', () => process.send?.({ busy: fs.existsSync(${JSON.stringify(idle)}) ? 0 : 1 }))\nsetInterval(() => {}, 1e6)\n`,
  )
  const runner = Bun.spawn([process.execPath, join(import.meta.dir, '..', 'dev.ts'), app], { stdout: 'ignore', stderr: 'ignore' })
  try {
    const count = () => readFileSync(boots, 'utf8').length
    await until(() => count() >= 1)
    await Bun.sleep(200)
    appendFileSync(app, '// edit\n')
    await Bun.sleep(2500)
    expect(count()).toBe(1) // Still the first server: its run was not cut off.
    writeFileSync(idle, '')
    await until(() => count() >= 2)
  } finally {
    runner.kill()
    await runner.exited
  }
}, 20_000)
