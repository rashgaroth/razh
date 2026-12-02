import { expect, test } from 'bun:test'
import { agentError, CONTINUE, retryPrompt, syntheticError } from '@/features/sessions/chat/agentError'
import type { HistoryMessage } from '@/lib/types'

test('sorts real Claude and Codex failures into auth, network and api', () => {
  expect(agentError('Please run /login · API Error: 401 OAuth access token has expired. Re-authenticate to continue.')).toEqual({
    kind: 'auth',
    status: 401,
    detail: 'OAuth access token has expired. Re-authenticate to continue.',
  })
  expect(agentError("API Error: Can't reach the API server — check your internet or DNS (ENOTFOUND)").kind).toBe('network')
  expect(agentError('API Error: Connection lost mid-response. The response above may be incomplete.').kind).toBe('network')
  expect(agentError('Request timed out').kind).toBe('network')
  expect(agentError('stream disconnected before completion: error sending request').kind).toBe('network')
  expect(agentError('unexpected status 401 Unauthorized: Missing bearer').kind).toBe('auth')
  const overloaded = agentError('API Error: 529 {"type":"error","error":{"type":"overloaded_error","message":"Overloaded"}}')
  expect(overloaded).toEqual({ kind: 'api', status: 529, detail: 'Overloaded' })
  // A long timeout hint names API_TIMEOUT_MS; it is still a network failure, not an auth one.
  expect(agentError('API Error: No response from API (waited 4m). Raise API_TIMEOUT_MS to wait longer.').kind).toBe('network')
  // Codex's code wins over a message that names neither.
  expect(agentError('Request failed', 'unauthorized').kind).toBe('auth')
  expect(agentError('Request failed', 'responseStreamDisconnected').kind).toBe('network')
  expect(agentError('Slow down', 'rateLimitExceeded').status).toBe(429)
  expect(agentError('Claude Code process exited with code 1')).toEqual({ kind: 'api', status: undefined, detail: 'Claude Code process exited with code 1' })
})

const user = (text: string): HistoryMessage => ({ uuid: text, type: 'user', content: [{ type: 'text', text }] })
const reply = (text: string, model = 'claude-opus'): HistoryMessage => ({ uuid: text, type: 'assistant', model, content: [{ type: 'text', text }] })

test('only synthetic error replies count as errors', () => {
  expect(syntheticError(reply('API Error: Request timed out', '<synthetic>'))).toBe('API Error: Request timed out')
  expect(syntheticError(reply('No response requested.', '<synthetic>'))).toBeUndefined()
  expect(syntheticError(reply('API Error: talking about errors'))).toBeUndefined()
})

test('retry resends a prompt that got nothing back, and asks to continue a turn that failed partway', () => {
  const err = reply('API Error: Request timed out', '<synthetic>')
  expect(retryPrompt([user('fix the header'), err], 1)).toBe('fix the header')
  expect(retryPrompt([user('fix the header'), reply('Looking at it'), err], 2)).toBe(CONTINUE)
  // Retrying again after another failure still finds the prompt.
  expect(retryPrompt([user('fix it'), err, user('fix it'), err], 3)).toBe('fix it')
  // A failed run (no error row) retries from the end of the list.
  expect(retryPrompt([user('hi')], 1)).toBe('hi')
  expect(retryPrompt([], 0)).toBe(CONTINUE)
})
