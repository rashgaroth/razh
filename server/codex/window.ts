import { open, readdir } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'

/**
 * How full a Codex thread's context is, from the last `token_count` event in
 * its rollout file: the tokens of the latest request against the model's
 * context window. Only the file's tail is read.
 */
export type CodexWindow = { used: number; size: number }

const ROOTS = [join(homedir(), '.codex', 'sessions'), join(homedir(), '.codex', 'archived_sessions')]
const TAIL = 1024 * 1024

const paths = new Map<string, string>()

async function find(threadId: string, root: string, depth = 0): Promise<string | undefined> {
  const entries = await readdir(root, { withFileTypes: true }).catch(() => [])
  for (const e of entries) {
    if (e.isFile() && e.name.startsWith('rollout-') && e.name.endsWith(`${threadId}.jsonl`)) return join(root, e.name)
  }
  // Rollouts live under YYYY/MM/DD; newest folders first.
  if (depth >= 3) return undefined
  for (const e of entries.filter((d) => d.isDirectory()).sort((a, b) => b.name.localeCompare(a.name))) {
    const hit = await find(threadId, join(root, e.name), depth + 1)
    if (hit) return hit
  }
  return undefined
}

export async function codexWindow(threadId: string): Promise<CodexWindow | undefined> {
  let path = paths.get(threadId)
  if (!path) {
    for (const root of ROOTS) if ((path = await find(threadId, root))) break
    if (!path) return undefined
    paths.set(threadId, path)
  }
  try {
    const fh = await open(path, 'r')
    try {
      const { size } = await fh.stat()
      const start = Math.max(0, size - TAIL)
      const buf = Buffer.alloc(size - start)
      await fh.read(buf, 0, buf.length, start)
      const lines = buf.toString('utf8').split('\n')
      for (let i = lines.length - 1; i >= 0; i--) {
        if (!lines[i].includes('"token_count"')) continue
        try {
          const info = JSON.parse(lines[i]).payload?.info
          const used = info?.last_token_usage?.total_tokens
          if (typeof used === 'number' && typeof info.model_context_window === 'number') return { used, size: info.model_context_window }
        } catch {
          // A cut first line; keep looking back.
        }
      }
      return undefined
    } finally {
      await fh.close()
    }
  } catch {
    paths.delete(threadId)
    return undefined
  }
}
