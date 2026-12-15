import { agentQueue, busyCount, pipeline, scheduler } from './app'
import { reapAll } from './claude/query'
import { HOST, PORT } from './config'
import { attachServer } from './events'
import { handle } from './http/handler'
import { websocket } from './http/socket'

/**
 * Boots RAZH's server on loopback. Layers, outermost first:
 *   http/      transport: request dispatch, REST routes, the WebSocket protocol
 *   app.ts     composition root: the shared services
 *   events.ts  fan-out of run events to socket subscribers
 *   <domain>/  claude, codex, git, fs, tools, account, usage, core
 */

const server = Bun.serve({ hostname: HOST, port: PORT, fetch: handle, websocket })
attachServer(server)
scheduler.start()
agentQueue.pump()
void pipeline.start()

// The dev runner (server/dev.ts) asks before it restarts, so a turn in progress or a question waiting on the user is not cut off.
process.on('message', () => {
  process.send?.({ busy: busyCount() })
})

// Claude CLIs run in process groups of their own, so Ctrl-C or a dev restart no longer reaches them (or their MCP servers) directly.
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => void reapAll().finally(() => process.exit(0)))
}

console.log(`razh listening on http://${server.hostname}:${server.port}`)
