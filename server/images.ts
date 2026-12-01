import { createHash } from 'node:crypto'

/**
 * Images pasted into a conversation live inline in the transcript as base64.
 * History responses carry only an id; the bytes are kept here and served by
 * `GET /api/images/:id`, so a long session with screenshots stays a small JSON.
 * Ids are content hashes, so the same image is stored once and can be cached
 * by the browser forever. Reading a session's history fills the store again
 * after a restart.
 */
const MAX_BYTES = 256 * 1024 * 1024

/** Raster types only: an SVG or anything else could carry script. */
export const SAFE_TYPES = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp'])

const store = new Map<string, { mediaType: string; bytes: Uint8Array<ArrayBuffer> }>()
let total = 0

export function stashImage(mediaType: unknown, base64: unknown): string | undefined {
  if (typeof mediaType !== 'string' || !SAFE_TYPES.has(mediaType) || typeof base64 !== 'string') return undefined
  const id = createHash('sha256').update(base64).digest('hex').slice(0, 32)
  const hit = store.get(id)
  if (hit) {
    // Refresh its place so the least recently seen image goes first.
    store.delete(id)
    store.set(id, hit)
    return id
  }
  const bytes = new Uint8Array(Buffer.from(base64, 'base64'))
  store.set(id, { mediaType, bytes })
  total += bytes.length
  for (const [oldId, old] of store) {
    if (total <= MAX_BYTES) break
    store.delete(oldId)
    total -= old.bytes.length
  }
  return id
}

export function getImage(id: string) {
  return store.get(id)
}

/** Accepts `data:image/png;base64,...` URLs, the form Codex uses for pasted images. */
export function stashDataUrl(url: unknown) {
  const m = typeof url === 'string' ? url.match(/^data:([^;,]+);base64,(.+)$/s) : null
  return m ? stashImage(m[1], m[2]) : undefined
}
