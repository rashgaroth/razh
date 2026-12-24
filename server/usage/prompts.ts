/**
 * Prompts a person typed, read from Claude Code transcripts.
 *
 * Only prompts from outside RAZH are taken here: the phone over Remote Control
 * (`clientPlatform: 'ios'`), the terminal (`entrypoint: 'cli'`) and the Claude
 * desktop app. Prompts sent from RAZH are recorded by the socket as they
 * arrive (`work.ts`), since a transcript cannot tell them from other SDK
 * automation such as schedules and agent tasks.
 */

/** Where a prompt was typed. */
export type PromptSource = 'razh' | 'phone' | 'terminal' | 'desktop'

/** One prompt, as stored in the `prompts` table. */
export type PromptRow = { id: string; session_id: string; provider: 'claude' | 'codex'; source: PromptSource; ts: number; words: number }

/** Lines the CLI writes as user turns that the person did not type as a prompt. */
const NOT_TYPED = ['<command-', '<local-command-', '<bash-', 'Caveat:', '[Request interrupted']

/** Words in a prompt, split on whitespace. */
export const countWords = (text: string) => text.split(/\s+/).filter(Boolean).length

function sourceOf(d: Record<string, unknown>): PromptSource | null {
  if (d.clientPlatform === 'ios') return 'phone'
  if (d.entrypoint === 'cli') return 'terminal'
  if (d.entrypoint === 'claude-desktop') return 'desktop'
  return null
}

function textOf(content: unknown): string {
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  return content
    .filter((b) => b?.type === 'text' && typeof b.text === 'string')
    .map((b) => b.text as string)
    .join('\n')
}

/** Parses one transcript line; returns a prompt row for a human prompt typed outside RAZH. */
export function parsePrompt(line: string): PromptRow | null {
  if (!line.includes('"type":"user"')) return null
  let d: any
  try {
    d = JSON.parse(line)
  } catch {
    return null
  }
  if (d?.type !== 'user' || d.isMeta || d.isSidechain || d.isCompactSummary) return null
  if (d.turnOrigin !== undefined && d.turnOrigin !== 'human') return null
  const source = sourceOf(d)
  if (!source) return null
  const text = textOf(d.message?.content).trim()
  if (!text || NOT_TYPED.some((p) => text.startsWith(p))) return null
  const ts = Date.parse(d.timestamp)
  if (typeof d.sessionId !== 'string' || typeof d.uuid !== 'string' || Number.isNaN(ts)) return null
  return { id: d.uuid, session_id: d.sessionId, provider: 'claude', source, ts, words: countWords(text) }
}
