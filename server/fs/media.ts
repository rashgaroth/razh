import { lstat, realpath, stat } from 'node:fs/promises'
import { expand } from './browse'
import { moveToTrash } from '../core/trash'

/**
 * Media files the agent made or pointed to, served to the chat and the Output
 * box. Only these types are ever served, judged by the real path behind any
 * symlink, so a `.png` link to a key file is refused. Everything stays behind
 * the app's guard (loopback host and token cookie).
 */
export const MEDIA_TYPES: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  avif: 'image/avif',
  svg: 'image/svg+xml',
  bmp: 'image/bmp',
  mp4: 'video/mp4',
  m4v: 'video/mp4',
  mov: 'video/quicktime',
  webm: 'video/webm',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  m4a: 'audio/mp4',
  aac: 'audio/aac',
  ogg: 'audio/ogg',
  oga: 'audio/ogg',
  flac: 'audio/flac',
  opus: 'audio/ogg',
  pdf: 'application/pdf',
}

const extOf = (path: string) => path.slice(path.lastIndexOf('.') + 1).toLowerCase()

/** The media file behind `input` (`~` allowed), or undefined when it is missing or not media. */
export async function resolveMedia(input: string) {
  if (!input.startsWith('/') && !input.startsWith('~/')) return undefined
  try {
    const path = await realpath(expand(input))
    const type = MEDIA_TYPES[extOf(path)]
    if (!type || !MEDIA_TYPES[extOf(input)]) return undefined
    const info = await stat(path)
    return info.isFile() ? { path, type, size: info.size, mtime: info.mtimeMs } : undefined
  } catch {
    return undefined
  }
}

export async function fileInfo(input: string) {
  const media = await resolveMedia(input)
  return media ? { exists: true, size: media.size, mtime: Math.round(media.mtime) } : { exists: false }
}

/** Streams the file; Bun answers Range requests (206) itself, which video and audio seeking need. */
export async function serveFile(input: string, versioned: boolean) {
  const media = await resolveMedia(input)
  if (!media) return Response.json({ error: 'No media file at this path.' }, { status: 404 })
  const headers = new Headers({
    'content-type': media.type,
    'x-content-type-options': 'nosniff',
    // A URL with ?v=<mtime> names one version of the file; without it, always ask again.
    'cache-control': versioned ? 'private, max-age=31536000, immutable' : 'no-cache',
  })
  // An SVG opened in its own tab could run script on this origin; sandboxing gives it none.
  // PDFs are left alone: Chrome's viewer refuses to open a sandboxed document.
  if (media.type === 'image/svg+xml') headers.set('content-security-policy', "sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src data:")
  return new Response(Bun.file(media.path), { headers })
}

/** Shows the file in Finder. */
export async function reveal(input: string) {
  const media = await resolveMedia(input)
  if (!media) return false
  Bun.spawn(['open', '-R', media.path], { stdout: 'ignore', stderr: 'ignore' })
  return true
}

/**
 * Moves a media file the Output box lists to the Trash. Same media-only rule
 * as serving; a symlink is refused, so the file behind it is never touched.
 */
export async function trashMedia(input: string, opts?: { home?: string }) {
  const media = await resolveMedia(input)
  if (!media) return false
  if ((await lstat(expand(input))).isSymbolicLink()) throw new Error('This is a link; remove the file it points to in Finder.')
  await moveToTrash(media.path, opts)
  return true
}
