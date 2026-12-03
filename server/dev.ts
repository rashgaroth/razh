/**
 * Dev runner for the API server: a fresh `bun server/index.ts` per change.
 *
 * Replaces `bun --watch`, which restarts by re-executing itself in the same
 * PID. Children alive at that moment (Agent SDK CLIs, the Codex app-server)
 * are unknown to the new image, so nothing waits on them and each one stays
 * a zombie after it exits. Here the old server process ends instead; its
 * children are re-parented to launchd, which reaps them.
 *
 * A restart also cuts every run off from the server mid-turn: a question or
 * approval the agent asks then fails at once ("Stream closed"). So before
 * restarting, the runner asks the server over IPC how many runs are running,
 * waiting on the user, or attached to a phone over Remote Control, and waits
 * until there are none.
 *
 * Usage: bun server/dev.ts [entry]   (entry defaults to server/index.ts)
 */
import { watch } from 'node:fs'
import { dirname, resolve } from 'node:path'

const entry = resolve(process.argv[2] ?? resolve(import.meta.dir, 'index.ts'))
const ASK_MS = 1000
const POLL_MS = 2000

let reply: ((busy: number) => void) | null = null
let server: ReturnType<typeof start> | null = null
let queue = Promise.resolve()
let queued = false
let timer: Timer | undefined

function start() {
  return Bun.spawn([process.execPath, entry], {
    stdio: ['inherit', 'inherit', 'inherit'],
    ipc: (message: { busy?: number }) => reply?.(Number(message?.busy) || 0),
  })
}

/** Runs in progress on the server; 0 when it does not answer (crashed, still booting, or no IPC hook). */
function busy(s: NonNullable<typeof server>) {
  return new Promise<number>((done) => {
    const finish = (n: number) => {
      reply = null
      clearTimeout(t)
      done(n)
    }
    const t = setTimeout(() => finish(0), ASK_MS)
    reply = finish
    try {
      s.send('busy?')
    } catch {
      finish(0)
    }
  })
}

/** Restarts run one at a time, so two servers never hold the port together; saves made while one waits share it. */
function restart() {
  if (queued) return
  queued = true
  queue = queue.then(async () => {
    for (let n = server ? await busy(server) : 0, told = false; n > 0; n = await busy(server!)) {
      if (!told) console.log(`[dev] Restart waits for ${n} run(s) to finish, be answered, or leave Remote Control.`)
      told = true
      await Bun.sleep(POLL_MS)
    }
    queued = false // A save from here on needs a restart of its own.
    server?.kill()
    await server?.exited
    server = start()
  })
}

// No extension filter: atomic saves (Claude's Edit, most editors) are reported only by their temp name, e.g. `index.ts.tmp.123.ab`.
watch(dirname(entry), { recursive: true }, (_event, file) => {
  if (file?.includes('.test.')) return
  clearTimeout(timer)
  timer = setTimeout(restart, 100) // One restart per burst of saves.
})

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    server?.kill()
    process.exit(0)
  })
}

restart()
