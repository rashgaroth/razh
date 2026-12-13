import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

/**
 * An agent's picture: one emoji, or an uploaded image kept in the workspace's
 * folder (so deleting the workspace removes it). `Agent.avatar` holds the
 * emoji, or `image:<ext>:<version>` for an upload; the version changes with
 * each upload so the page never shows a cached old one.
 */

/** Uploaded pictures this size or smaller; the page sends a 256 px WebP. */
export const MAX_AVATAR_BYTES = 512 * 1024

/** Picture types and the extension each is saved with. */
export const AVATAR_TYPES: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' }

/** Whether `v` is one emoji: a single grapheme drawn as a picture (flags and joined sequences included). */
export function isEmoji(v: unknown): v is string {
  if (typeof v !== 'string' || !v || v.length > 16) return false
  const graphemes = [...new Intl.Segmenter('en', { granularity: 'grapheme' }).segment(v)]
  return graphemes.length === 1 && /\p{Extended_Pictographic}|\p{Regional_Indicator}/u.test(v)
}

const folder = (wsDir: string) => join(wsDir, 'avatars')

/** The file of an uploaded picture, from the agent's `avatar` value; undefined for an emoji or none. */
export function avatarFile(wsDir: string, agentId: string, avatar: string) {
  const ext = avatar.match(/^image:(png|jpg|webp):/)?.[1]
  return ext ? join(folder(wsDir), `${agentId}.${ext}`) : undefined
}

/** Removes every uploaded picture of an agent. */
export function removeAvatar(wsDir: string, agentId: string) {
  for (const ext of Object.values(AVATAR_TYPES)) rmSync(join(folder(wsDir), `${agentId}.${ext}`), { force: true })
}

/** Saves an uploaded picture in place of the old one; returns the agent's new `avatar` value. */
export function saveAvatar(wsDir: string, agentId: string, mediaType: string, bytes: Uint8Array, now = Date.now()) {
  const ext = AVATAR_TYPES[mediaType]
  if (!ext) throw new Error('A picture is a PNG, JPEG or WebP image.')
  if (bytes.byteLength > MAX_AVATAR_BYTES) throw new Error('This picture is over 512 KB.')
  removeAvatar(wsDir, agentId)
  mkdirSync(folder(wsDir), { recursive: true })
  writeFileSync(join(folder(wsDir), `${agentId}.${ext}`), bytes)
  return `image:${ext}:${now}`
}
