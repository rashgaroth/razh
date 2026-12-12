import type { Server } from 'bun'
import type { ServerEvent } from './claude/runner'
import { createLedger } from './core/ledger'
import type { TermEvent } from './term/pty'

/**
 * Event fan-out from the runners to WebSocket subscribers, and the per-session
 * state derived from those events: which sessions RAZH has driven and what each
 * running turn is doing.
 */

/** The pub/sub topic a session's events go to. */
export const topic = (sessionId: string) => `s:${sessionId}`

/** The pub/sub topic a session's shell output goes to; only views showing the shell subscribe. */
export const termTopic = (sessionId: string) => `t:${sessionId}`

/** Sessions RAZH has run at least once; persisted so the mark survives restarts. */
export const driven = createLedger()

type Phase = Extract<ServerEvent, { type: 'phase' }>
/** Each running turn's start and current phase, so a view opened midway shows what is going on and for how long. */
export const turns = new Map<string, { since: number; phase: Phase['phase']; tool?: string; retry?: Phase['retry'] }>()

let server: Server<undefined> | undefined
/** Hands the running server to `publish`; called once `Bun.serve` is up. */
export function attachServer(s: Server<undefined>) {
  server = s
}

/**
 * An event for every open tab: the schedule list changed, a chat's to-do note did (sent to all, so lists can mark it),
 * a workspace or its agents, items or inbox did, the agent queue's settings did, or WhatsApp's connection did.
 */
export type AppEvent =
  | { type: 'schedules' }
  | { type: 'todos'; sessionId: string }
  | { type: 'workspace'; workspaceId: string }
  | { type: 'queue' }
  | { type: 'whatsapp' }

/** Sends an app-wide event to every socket over the `all` topic. */
export function broadcast(event: AppEvent) {
  server?.publish('all', JSON.stringify(event))
}

export function publish(sessionId: string, event: ServerEvent) {
  // Every run here, Claude's or Codex's, reports a status first: that marks the session as RAZH's.
  if (event.type === 'status') driven.add(sessionId)
  if (event.type === 'status' && event.status === 'running' && !turns.has(sessionId)) turns.set(sessionId, { since: Date.now(), phase: 'thinking' })
  if (event.type === 'status' && (event.status === 'idle' || event.status === 'error')) turns.delete(sessionId)
  if (event.type === 'phase') {
    const turn = turns.get(sessionId)
    if (turn) Object.assign(turn, { phase: event.phase, tool: event.tool, retry: event.retry })
  }
  const data = JSON.stringify(event)
  server?.publish(topic(sessionId), data)
  // Status changes also go to everyone, so list badges stay current.
  if (event.type === 'status') server?.publish('all', data)
}

/** Sends a session shell's output or exit to the views attached to it. */
export function publishTerm(sessionId: string, event: TermEvent) {
  server?.publish(termTopic(sessionId), JSON.stringify(event))
}
