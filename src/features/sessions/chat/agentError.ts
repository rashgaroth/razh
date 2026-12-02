import { cliText } from './cliText'
import type { HistoryMessage } from '@/lib/types'

/**
 * Why an agent's turn failed, read from the text it reported: the synthetic
 * "API Error: …" reply Claude Code writes into the transcript, or the message
 * a run stopped with (a crashed Claude run, a failed Codex turn).
 */
export type AgentErrorKind = 'auth' | 'network' | 'api'

export type AgentError = { kind: AgentErrorKind; status?: number; detail: string }

const AUTH =
  /\/login|\b401\b|unauthori[sz]ed|authentication|access token|oauth|not logged in|log ?in again|sign in again|invalid (x-)?api[ -]key|token (has )?expired|refresh token/i
const NETWORK =
  /ENOTFOUND|ECONNREFUSED|ECONNRESET|ETIMEDOUT|EAI_AGAIN|ENETUNREACH|can't reach|cannot reach|connection (lost|refused|reset|error|closed)|stopped arriving|no response from|timed out|internet|\bdns\b|stream disconnected|error sending request|fetch failed|socket hang up|network/i

/** Claude Code's own reply when a turn ends with nothing to say; not a failure. */
const NO_RESPONSE = 'No response requested.'

/** Codex's error codes, where they say more than its message does. */
const CODES: Record<string, { kind: AgentErrorKind; status?: number }> = {
  unauthorized: { kind: 'auth', status: 401 },
  httpConnectionFailed: { kind: 'network' },
  responseStreamConnectionFailed: { kind: 'network' },
  responseStreamDisconnected: { kind: 'network' },
  rateLimitExceeded: { kind: 'api', status: 429 },
  usageLimitExceeded: { kind: 'api', status: 429 },
  serverOverloaded: { kind: 'api', status: 529 },
  internalServerError: { kind: 'api', status: 500 },
}

export function agentError(text: string, code?: string): AgentError {
  const raw = text.replace(/^Please run \/login · /, '').replace(/^API Error:\s*/, '').trim()
  const status = Number(/^(\d{3})\b/.exec(raw)?.[1]) || undefined
  // Error bodies often arrive as the API's JSON; its message is the readable part.
  const fromJson = /"message"\s*:\s*"((?:[^"\\]|\\.)*)"/.exec(raw)?.[1]?.replace(/\\(.)/g, '$1')
  const detail = (fromJson ?? raw.replace(/^\d{3}\s+/, '')).trim() || text.trim()
  const known = code ? CODES[code] : undefined
  if (known) return { kind: known.kind, status: status ?? known.status, detail }
  const kind: AgentErrorKind = AUTH.test(text) ? 'auth' : NETWORK.test(text) ? 'network' : 'api'
  return { kind, status, detail }
}

/** The error text of a synthetic API error reply, or undefined for any other message. */
export function syntheticError(m: HistoryMessage): string | undefined {
  if (m.type !== 'assistant' || m.model !== '<synthetic>') return
  const text = m.content.map((b) => (b.type === 'text' ? b.text : '')).join('\n').trim()
  return text && text !== NO_RESPONSE ? text : undefined
}

export const CONTINUE = 'Continue from where you stopped.'

/**
 * What Retry sends for a failure at `at` in the visible rows: the prompt again
 * when the turn failed before the agent did anything, or a nudge to continue
 * when it failed partway (resending the prompt would redo finished work).
 */
export function retryPrompt(rows: HistoryMessage[], at: number): string {
  for (let i = Math.min(at, rows.length) - 1; i >= 0; i--) {
    const m = rows[i]
    if (m.type === 'assistant') {
      if (syntheticError(m)) continue
      return CONTINUE
    }
    if (m.type !== 'user') continue
    const text = m.content.find((b) => b.type === 'text')?.text
    const parsed = text ? cliText(text) : null
    if (parsed?.kind === 'text') return parsed.text
  }
  return CONTINUE
}
