import { query } from '@anthropic-ai/claude-agent-sdk'
import type { WorkspaceStore } from './store'

/**
 * Writes a workspace's CLAUDE.md: Claude reads the workspace folders (their
 * own guides, READMEs, manifests and layout) with read-only tools and replies
 * with the file. One at a time, so adding several workspaces does not start
 * several Claude processes.
 */

const TIMEOUT_MS = 6 * 60_000
const READ_TOOLS = ['Read', 'Grep', 'Glob']

/** The instructions for one workspace. */
export function guidePrompt(name: string, folders: string[]) {
  return [
    `Write the CLAUDE.md for a workspace named "${name}" that groups these project folders:`,
    ...folders.map((f) => `- ${f}`),
    '',
    'Read each folder first: its CLAUDE.md or AGENTS.md if any, README, package or build manifest, and top-level layout. Do not read more than you need.',
    'Then reply with the file content only, in Markdown, no code fence around it. Cover:',
    '- One line on what the workspace is.',
    '- A table of the folders: path, what it is, stack.',
    '- How the projects relate (shared APIs, which calls which, shared accounts or data).',
    '- Commands per project: install, dev, typecheck, test, lint, build.',
    '- Conventions an agent must follow, taken from the projects’ own guides, with a pointer to each guide.',
    'Keep it under 120 lines, professional English, no guesses: leave out what the files do not say.',
  ].join('\n')
}

/** Strips a code fence the model may have put around the whole reply. */
export function unfence(text: string) {
  const m = text.trim().match(/^```(?:markdown|md)?\n([\s\S]*?)\n```$/)
  return (m ? m[1]! : text).trim() + '\n'
}

/** Asks Claude for the file; the default writer for `createGuideWriter`. */
async function askClaude(prompt: string, cwd: string, folders: string[]) {
  const q = query({
    prompt,
    options: {
      cwd,
      additionalDirectories: folders,
      model: 'sonnet',
      tools: READ_TOOLS,
      settingSources: [],
      strictMcpConfig: true,
      settings: { disableClaudeAiConnectors: true },
      persistSession: false,
      maxTurns: 40,
      permissionMode: 'default',
      canUseTool: async (tool, input) => (READ_TOOLS.includes(tool) ? { behavior: 'allow', updatedInput: input } : { behavior: 'deny', message: 'Read-only.' }),
    },
  })
  const timer = setTimeout(() => q.close(), TIMEOUT_MS)
  try {
    for await (const m of q) {
      if (m.type !== 'result') continue
      // A missing login still ends in a "success" whose text is the error.
      if (m.subtype !== 'success' || m.is_error || !m.result.trim()) throw new Error(m.subtype === 'success' && m.result.trim() ? m.result.trim() : 'Claude could not write the CLAUDE.md.')
      return m.result
    }
    throw new Error('Claude stopped before answering.')
  } finally {
    clearTimeout(timer)
    q.close()
  }
}

/** Longest card description taken from a CLAUDE.md. */
const SUMMARY_MAX = 160

/**
 * The first prose paragraph of a CLAUDE.md as plain text, cut at a word near
 * 160 characters: the card line for a workspace nobody described.
 */
export function summary(guide: string) {
  const para = guide
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .find((p) => p && !/^(?:#|[-*+] |\d+\. |\||```|>)/.test(p))
  if (!para) return ''
  const text = para
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[*_`]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
  if (text.length <= SUMMARY_MAX) return text
  const cut = text.slice(0, SUMMARY_MAX)
  return `${cut.slice(0, cut.lastIndexOf(' ') > 80 ? cut.lastIndexOf(' ') : SUMMARY_MAX).replace(/[,;:.]$/, '')}…`
}

/** A serial writer: `generate(id)` queues a workspace and resolves once its file is written or has failed. */
export function createGuideWriter(store: WorkspaceStore, ask = askClaude) {
  // A guide that was being written when RAZH last stopped never will be.
  for (const ws of store.list()) if (ws.guideState === 'generating') store.setGuideState(ws.id, 'error', 'RAZH stopped before CLAUDE.md was written. Write it again.')
  let chain = Promise.resolve()
  return {
    generate(id: string) {
      const ws = store.get(id)
      if (!ws) throw new Error('No workspace with this id.')
      store.setGuideState(id, 'generating')
      chain = chain.then(async () => {
        const now = store.get(id)
        if (!now) return
        try {
          const guide = unfence(await ask(guidePrompt(now.name, now.folders), store.dir(id), now.folders))
          // Deleted while Claude was reading: writing would bring its folder back.
          if (!store.get(id)) return
          store.writeGuide(id, guide)
          if (!store.get(id)?.description) store.update(id, { description: summary(guide) })
        } catch (err) {
          store.setGuideState(id, 'error', err instanceof Error ? err.message : String(err))
        }
      })
      return chain
    },
  }
}

export type GuideWriter = ReturnType<typeof createGuideWriter>
