import { statSync } from 'node:fs'
import type { PermissionMode } from '@anthropic-ai/claude-agent-sdk'
import { EFFORTS, type Attachment, type Effort } from '../claude/runner'
import { SAFE_TYPES } from '../core/images'
import type { ReportFilter } from '../usage/report'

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

/**
 * The range, provider and project an analytics report is asked for
 * (`?days=7|…|all&provider=&project=`), or the error to answer with.
 */
export function reportFilter(url: URL): ReportFilter | { error: string } {
  const range = url.searchParams.get('days')
  const days = range === 'all' || range === null ? null : Number(range)
  if (days !== null && (!Number.isInteger(days) || days < 1 || days > 3650)) return { error: 'Invalid range.' }
  const provider = url.searchParams.get('provider') ?? undefined
  if (provider !== undefined && !isProvider(provider)) return { error: 'Unknown provider.' }
  const project = url.searchParams.get('project') ?? undefined
  if (project !== undefined && (!project.startsWith('/') || project.length > 4096)) return { error: 'Invalid project.' }
  return { days, provider, project }
}

export function isDir(path: string) {
  try {
    return statSync(path).isDirectory()
  } catch {
    return false
  }
}

const MB = 1024 * 1024
const MAX_ATTACHMENTS = 10
/** Decoded size limits: the API's own image limit, a sane PDF size, and a cap per message. */
const MAX_IMAGE = 5 * MB
const MAX_PDF = 10 * MB
const MAX_ATTACHED = 24 * MB
/** Characters in one long paste; well past any log or file worth pasting, short of the payload cap. */
const MAX_PASTE = 500_000
/** Plain base64, as attachments and uploaded pictures arrive. */
export const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/

/** Checks attachments sent with a message (socket or HTTP); returns them typed, or undefined when any is invalid. */
export function validAttachments(v: unknown, provider: Provider): Attachment[] | undefined {
  if (v === undefined) return []
  if (!Array.isArray(v) || v.length > MAX_ATTACHMENTS) return undefined
  let total = 0
  for (const a of v) {
    if (typeof a !== 'object' || a === null) return undefined
    const { kind, name, mediaType, data } = a as Record<string, unknown>
    if (typeof name !== 'string' || name.length > 255 || typeof data !== 'string') return undefined
    // A long paste is plain text; images and PDFs are base64.
    if (kind === 'text') {
      if (mediaType !== 'text/plain' || data.length > MAX_PASTE) return undefined
      total += data.length
      continue
    }
    if (!BASE64.test(data)) return undefined
    const bytes = Math.floor((data.length * 3) / 4)
    total += bytes
    if (kind === 'image' && (!SAFE_TYPES.has(mediaType as string) || bytes > MAX_IMAGE)) return undefined
    // Codex takes images only.
    if (kind === 'pdf' && (provider !== 'claude' || mediaType !== 'application/pdf' || bytes > MAX_PDF)) return undefined
    if (kind !== 'image' && kind !== 'pdf') return undefined
  }
  return total > MAX_ATTACHED ? undefined : (v as Attachment[])
}
