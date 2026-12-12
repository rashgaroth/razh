import { stashDataUrl } from '../core/images'
import { splitPasted } from './pasted'
import { CodexError, type createCodexRpc } from './rpc'

type Rpc = ReturnType<typeof createCodexRpc>

/** Session row in the same shape as Claude's, so the list and palette need no special cases. */
export type CodexSessionRow = {
  sessionId: string
  summary: string
  lastModified: number
  createdAt?: number
  firstPrompt?: string
  gitBranch?: string
  cwd?: string
  model?: string
  provider: 'codex'
  archived?: boolean
  razh?: boolean
}

type Block = { type: string; [k: string]: unknown }
export type CodexMessage = { uuid: string; type: 'user' | 'assistant'; content: Block[] }

const MAX_OUTPUT = 16_000
const MAX_ITEMS = 5_000

const clip = (s: string) => (s.length > MAX_OUTPUT ? `${s.slice(0, MAX_OUTPUT)}\n… truncated` : s)

/** `/bin/zsh -lc "rg -n foo"` → `rg -n foo`: the shell wrapper is noise in a tool row. */
export function unwrapShell(command: string) {
  const m = command.match(/^\/bin\/(?:ba|z)?sh -l?c "([\s\S]*)"$/)
  return m ? m[1].replace(/\\(["\\$`])/g, '$1') : command
}

/** Maps one Codex thread item onto the block model the chat view already renders. */
export function toMessage(item: any): CodexMessage | null {
  const id = String(item.id)
  switch (item.type) {
    case 'userMessage': {
      const text = (item.content ?? [])
        .filter((c: any) => c.type === 'text')
        .map((c: any) => c.text)
        .join('\n')
      const images = (item.content ?? [])
        .filter((c: any) => c.type === 'image')
        .map((c: any) => ({ type: 'image', id: stashDataUrl(c.url) }))
      // Long pastes went in as tagged text (pasted.ts); they come back as the same chips Claude's show.
      const { pasted, rest } = splitPasted(text)
      const docs = pasted.map((p) => ({ type: 'document', title: p.title, mediaType: 'text/plain', text: p.text }))
      const content = [...docs, ...(rest.trim() ? [{ type: 'text', text: rest }] : []), ...images]
      return content.length ? { uuid: id, type: 'user', content } : null
    }
    case 'agentMessage':
      return item.text?.trim() ? { uuid: id, type: 'assistant', content: [{ type: 'text', text: item.text }] } : null
    case 'reasoning': {
      const text = [...(item.summary ?? []), ...(item.content ?? [])].join('\n\n').trim()
      return text ? { uuid: id, type: 'assistant', content: [{ type: 'thinking', thinking: text }] } : null
    }
    case 'plan':
      return item.text?.trim() ? { uuid: id, type: 'assistant', content: [{ type: 'text', text: item.text }] } : null
    case 'commandExecution':
      return {
        uuid: id,
        type: 'assistant',
        content: [
          { type: 'tool_use', id, name: 'Bash', input: { command: unwrapShell(item.command ?? ''), cwd: item.cwd } },
          ...(item.aggregatedOutput != null || item.exitCode != null
            ? [
                {
                  type: 'tool_result',
                  tool_use_id: id,
                  is_error: item.exitCode != null && item.exitCode !== 0,
                  content: clip(item.aggregatedOutput ?? ''),
                },
              ]
            : []),
        ],
      }
    case 'fileChange': {
      const changes = (item.changes ?? []) as { path: string; kind: unknown; diff: string }[]
      return {
        uuid: id,
        type: 'assistant',
        content: [
          {
            type: 'tool_use',
            id,
            name: 'Edit',
            // Each change keeps its kind and diff so the chat can draw it; `kind` arrives as { type } or a bare string.
            input: {
              file_path: changes.map((c) => c.path).join(', '),
              changes: changes.map((c) => ({ path: c.path, kind: (c.kind as { type?: string })?.type ?? c.kind, diff: c.diff })),
            },
          },
          {
            type: 'tool_result',
            tool_use_id: id,
            is_error: item.status === 'failed' || item.status === 'declined',
            content: clip(changes.map((c) => `${c.path}\n${c.diff}`).join('\n\n')),
          },
        ],
      }
    }
    case 'mcpToolCall':
      return {
        uuid: id,
        type: 'assistant',
        content: [
          { type: 'tool_use', id, name: `${item.server}/${item.tool}`, input: (item.arguments ?? {}) as Record<string, unknown> },
          ...(item.result || item.error
            ? [{ type: 'tool_result', tool_use_id: id, is_error: !!item.error, content: clip(JSON.stringify(item.error ?? item.result)) }]
            : []),
        ],
      }
    default:
      return null
  }
}

export function createCodexThreads(rpc: Rpc) {
  let cache: { at: number; rows: Promise<CodexSessionRow[]> } | null = null

  async function fetchAll(): Promise<CodexSessionRow[]> {
    // Codex lists archived threads (moved to ~/.codex/archived_sessions) only when asked.
    const [live, archived] = await Promise.all([fetchPages(false), fetchPages(true)])
    return [...live, ...archived]
  }

  async function fetchPages(archived: boolean): Promise<CodexSessionRow[]> {
    const rows: CodexSessionRow[] = []
    let cursor: string | null = null
    do {
      const page: any = await rpc.request('thread/list', { limit: 100, cursor, archived })
      for (const t of page.data ?? []) {
        if (t.parentThreadId || t.ephemeral) continue // Subagents and throwaway threads stay out of the list.
        rows.push({
          sessionId: t.id,
          summary: (t.name || t.preview || 'Untitled').slice(0, 120),
          lastModified: (t.updatedAt ?? t.createdAt ?? 0) * 1000,
          createdAt: t.createdAt ? t.createdAt * 1000 : undefined,
          firstPrompt: t.preview?.slice(0, 200),
          gitBranch: t.gitInfo?.branch ?? undefined,
          cwd: t.cwd ?? undefined,
          model: t.model ?? undefined,
          provider: 'codex',
          // Threads RAZH created carry its client name (older ones, its previous name).
          ...(t.originator === 'razh' || t.originator === 'nvp-assistant' ? { razh: true } : {}),
          ...(archived ? { archived: true } : {}),
        })
      }
      cursor = page.nextCursor ?? null
    } while (cursor)
    return rows
  }

  return {
    /** All saved threads, cached for 10 s; an error leaves the list without Codex rows. */
    list(): Promise<CodexSessionRow[]> {
      if (!cache || Date.now() - cache.at > 10_000) {
        cache = { at: Date.now(), rows: fetchAll().catch(() => []) }
      }
      return cache.rows
    },
    invalidate() {
      cache = null
    },
    async rename(threadId: string, name: string) {
      await rpc.request('thread/name/set', { threadId, name })
      cache = null
    },
    /** Archive moves the rollout to ~/.codex/archived_sessions; delete removes it. */
    async manage(threadId: string, action: 'archive' | 'unarchive' | 'delete') {
      await rpc.request(`thread/${action}`, { threadId })
      cache = null
    },
    async history(threadId: string): Promise<CodexMessage[]> {
      const out: CodexMessage[] = []
      let cursor: string | null = null
      let seen = 0
      do {
        let page: any
        try {
          page = await rpc.request('thread/items/list', { threadId, limit: 200, cursor })
        } catch (err) {
          // A thread created moments ago is not persisted yet; its first turn arrives live instead.
          if (err instanceof CodexError && err.code === -32601) return out
          throw err
        }
        for (const entry of page.data ?? []) {
          const m = toMessage(entry.item ?? entry)
          if (m) out.push(m)
        }
        seen += page.data?.length ?? 0
        cursor = page.nextCursor ?? null
      } while (cursor && seen < MAX_ITEMS)
      return out
    },
    async models() {
      const res: any = await rpc.request('model/list', {})
      return ((res.data ?? res.models ?? []) as any[])
        .filter((m) => !m.hidden)
        // The default model goes first; the app resolves a "Codex default" pick to it.
        .sort((a, b) => Number(!!b.isDefault) - Number(!!a.isDefault))
        .map((m) => ({
          value: m.id ?? m.model,
          displayName: m.displayName ?? m.id,
          description: m.description ?? '',
          supportedEffortLevels: ((m.supportedReasoningEfforts ?? []) as any[]).map((e) => e.reasoningEffort).filter(Boolean),
          defaultEffort: m.defaultReasoningEffort ?? undefined,
        }))
    },
  }
}
