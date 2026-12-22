import { homedir } from 'node:os'
import { join } from 'node:path'
import type { ModelInfo, SlashCommand } from '@anthropic-ai/claude-agent-sdk'
import { query } from './query'

/**
 * The Claude Code CLI outside a session: where its binary is, and what it
 * offers (models, commands) asked through a session that never starts a turn.
 */

const HOME = homedir()
const BUNDLED_CLAUDE = join(import.meta.dir, '..', '..', 'node_modules', '@anthropic-ai', `claude-agent-sdk-${process.platform}-${process.arch}`, 'claude')

/** The user's own `claude` on PATH, else the binary bundled with the Agent SDK. */
export const claudeBin = () => Bun.which('claude') ?? BUNDLED_CLAUDE

/** An input stream that never yields: the CLI starts, answers control requests, and sends nothing. */
export const idle = (): AsyncIterable<never> => ({ [Symbol.asyncIterator]: () => ({ next: () => new Promise(() => {}) }) })

let models: Promise<ModelInfo[]> | null = null

/** Models the installed CLI offers, asked once per server start. */
export function supportedModels() {
  models ??= (async () => {
    // Listing models needs no MCP server; loading every configured one for it only costs processes.
    const q = query({ prompt: idle(), options: { cwd: HOME, strictMcpConfig: true, settings: { disableClaudeAiConnectors: true } } })
    try {
      return await q.supportedModels()
    } finally {
      q.close()
    }
  })().catch((err) => {
    models = null
    throw err
  })
  return models
}

// ponytail: commands are cached per folder for 10 minutes; a skill added meanwhile shows after
// that, or at once in a session that is running (its live list is used instead).
const COMMANDS_TTL = 10 * 60_000
const commandCache = new Map<string, { at: number; list: Promise<SlashCommand[]> }>()

/** Commands and skills a session started in `cwd` would offer, without starting one. */
export function supportedCommands(cwd: string) {
  const hit = commandCache.get(cwd)
  if (hit && Date.now() - hit.at < COMMANDS_TTL) return hit.list
  const list = (async () => {
    const q = query({ prompt: idle(), options: { cwd } })
    try {
      return await q.supportedCommands()
    } finally {
      q.close()
    }
  })()
  commandCache.set(cwd, { at: Date.now(), list })
  list.catch(() => commandCache.delete(cwd))
  return list
}

/** Drops the folder's cached commands, so the next list reads skills from disk again. */
export function forgetCommands(cwd: string) {
  commandCache.delete(cwd)
}
