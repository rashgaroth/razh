import type { PermissionMode } from '@anthropic-ai/claude-agent-sdk'
import { statSync } from 'node:fs'
import { EFFORTS, type Effort } from '../claude/runner'
import { isCron } from './due'
import type { ScheduleInput } from './store'

/** Checks a schedule's fields, wherever they come from: the REST API or Claude's scheduler tools. */

/** Modes a schedule may run in. */
export const SCHEDULE_MODES: PermissionMode[] = ['default', 'acceptEdits', 'plan', 'bypassPermissions']
export const MAX_NAME = 80
export const MAX_PROMPT = 20_000

const isFolder = (path: string) => {
  try {
    return statSync(path).isDirectory()
  } catch {
    return false
  }
}

/** Why `patch` cannot be saved, or null when every field it sets is valid. */
export function scheduleError(patch: Partial<Record<keyof ScheduleInput, unknown>>): string | null {
  const { name, prompt, cron, cwd, model, effort, permissionMode, enabled } = patch
  if (name !== undefined && (typeof name !== 'string' || !name.trim() || name.length > MAX_NAME)) return `A name is 1 to ${MAX_NAME} characters.`
  if (prompt !== undefined && (typeof prompt !== 'string' || !prompt.trim() || prompt.length > MAX_PROMPT)) return 'The prompt is empty or too long.'
  if (cron !== undefined && (typeof cron !== 'string' || !isCron(cron)))
    return 'The cron expression is not valid: use five fields (minute hour day month weekday), like "0 7 * * *".'
  if (cwd !== undefined && (typeof cwd !== 'string' || !cwd.startsWith('/') || !isFolder(cwd))) return 'No folder at this path.'
  if (model !== undefined && (typeof model !== 'string' || !/^[\w.:[\]-]{1,100}$/.test(model))) return 'Invalid model.'
  if (effort !== undefined && !EFFORTS.includes(effort as Effort)) return 'Invalid effort.'
  if (permissionMode !== undefined && !SCHEDULE_MODES.includes(permissionMode as PermissionMode)) return 'Invalid permission mode.'
  if (enabled !== undefined && typeof enabled !== 'boolean') return 'Invalid enabled flag.'
  return null
}
