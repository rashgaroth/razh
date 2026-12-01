import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { createInterface } from 'node:readline'

/**
 * JSON-RPC client for `codex app-server` over stdio (one JSON object per line).
 *
 * One long-lived child serves every Codex thread. It is started on first use
 * and restarted with backoff if it exits; requests in flight at that moment
 * fail with a clear error instead of hanging.
 */

type Json = null | boolean | number | string | Json[] | { [k: string]: Json }

export class CodexError extends Error {
  constructor(
    message: string,
    readonly code?: number,
  ) {
    super(message)
  }
}

type ServerRequestHandler = (params: any) => Promise<unknown>
type NotificationHandler = (method: string, params: any) => void

export function createCodexRpc(command: string[] = ['codex', 'app-server'], clientName = 'razh') {
  let child: ChildProcessWithoutNullStreams | null = null
  let ready: Promise<void> | null = null
  let nextId = 1
  let restarts = 0
  const pending = new Map<number, { resolve: (v: any) => void; reject: (e: Error) => void; method: string }>()
  const handlers = new Map<string, ServerRequestHandler>()
  const listeners = new Set<NotificationHandler>()

  function write(msg: Record<string, unknown>) {
    child?.stdin.write(`${JSON.stringify(msg)}\n`)
  }

  function onLine(line: string) {
    let msg: any
    try {
      msg = JSON.parse(line)
    } catch {
      return
    }
    // Response to one of our requests.
    if (msg.id !== undefined && msg.method === undefined) {
      const p = pending.get(msg.id)
      if (!p) return
      pending.delete(msg.id)
      if (msg.error) p.reject(new CodexError(`${p.method}: ${msg.error.message ?? 'request failed'}`, msg.error.code))
      else p.resolve(msg.result)
      return
    }
    // Request from the server (approvals, user input): answer it.
    if (msg.id !== undefined && typeof msg.method === 'string') {
      const handler = handlers.get(msg.method)
      if (!handler) {
        write({ id: msg.id, error: { code: -32601, message: `razh does not handle ${msg.method}` } })
        return
      }
      handler(msg.params)
        .then((result) => write({ id: msg.id, result: result as Json }))
        .catch((err) => write({ id: msg.id, error: { code: -32000, message: err instanceof Error ? err.message : String(err) } }))
      return
    }
    if (typeof msg.method === 'string') listeners.forEach((l) => l(msg.method, msg.params))
  }

  function start(): Promise<void> {
    ready ??= new Promise<void>((resolve, reject) => {
      const [cmd, ...args] = command
      const proc = spawn(cmd, args, { stdio: ['pipe', 'pipe', 'pipe'] })
      child = proc
      createInterface({ input: proc.stdout }).on('line', onLine)
      proc.stderr.on('data', () => {}) // Drain; the app-server logs here.
      proc.on('error', (err) => {
        ready = null
        child = null
        reject(new CodexError(`Could not start Codex (${cmd}): ${err.message}`))
      })
      proc.on('exit', (code) => {
        child = null
        ready = null
        for (const [id, p] of pending) {
          pending.delete(id)
          p.reject(new CodexError(`Codex app-server exited (code ${code}) during ${p.method}`))
        }
        listeners.forEach((l) => l('razh/exited', { code }))
      })
      const init = nextId++
      pending.set(init, {
        method: 'initialize',
        resolve: () => {
          restarts = 0
          write({ method: 'initialized' })
          resolve()
        },
        reject,
      })
      write({
        id: init,
        method: 'initialize',
        params: { clientInfo: { name: clientName, title: 'RAZH', version: '0' }, capabilities: { experimentalApi: true, requestAttestation: false } },
      })
    }).catch(async (err) => {
      // Back off before the next caller retries a failed start.
      await new Promise((r) => setTimeout(r, Math.min(10_000, 500 * 2 ** restarts++)))
      throw err
    })
    return ready
  }

  async function request<T = any>(method: string, params: unknown = {}): Promise<T> {
    await start()
    return new Promise<T>((resolve, reject) => {
      const id = nextId++
      pending.set(id, { resolve, reject, method })
      write({ id, method, params: params as Json })
    })
  }

  return {
    request,
    /** Registers the answer to a server-to-client request such as an approval. */
    handle(method: string, handler: ServerRequestHandler) {
      handlers.set(method, handler)
    },
    onNotification(listener: NotificationHandler) {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
    stop() {
      child?.kill()
    },
  }
}
