import { statSync } from 'node:fs'
import type { PermissionMode } from '@anthropic-ai/claude-agent-sdk'
import { EFFORTS, type Effort } from '../claude/runner'

/** Checks for what arrives over HTTP and the socket. */

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
export const MODES: PermissionMode[] = ['default', 'acceptEdits', 'plan', 'bypassPermissions']

export const PROVIDERS = ['claude', 'codex'] as const
export type Provider = (typeof PROVIDERS)[number]
export const isProvider = (v: unknown): v is Provider => PROVIDERS.includes(v as Provider)

/** Codex effort names come from model/list, so only their shape is checked. */
export const isCodexEffort = (v: unknown) => v === undefined || (typeof v === 'string' && /^[a-z]{1,16}$/.test(v))
export const isClaudeEffort = (v: unknown) => v === undefined || EFFORTS.includes(v as Effort)
/** Aliases (`opus`, `opus[1m]`), full ids and Codex model names. */
export const MODEL_NAME = /^[\w.:[\]-]{1,100}$/

export function isDir(path: string) {
  try {
    return statSync(path).isDirectory()
  } catch {
    return false
  }
}
