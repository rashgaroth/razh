import type { Block, HistoryMessage } from '@/lib/types'
import { cliText } from './cliText'

/** Which messages and blocks a conversation draws, and the prompts in it; shared by the chat and an agent's tab. */

type ToolUse = Extract<Block, { type: 'tool_use' }>

/** A block the UI actually draws; tool results render inside their tool row. */
function renders(b: Block) {
  if (b.type === 'text') return b.text.trim() !== ''
  if (b.type === 'thinking') return b.thinking.trim() !== ''
  return b.type !== 'tool_result'
}

/** Drops CLI context meant for the model from user turns, keeping the parts a human reads. */
function userBlock(b: Block): Block | null {
  if (b.type !== 'text') return b
  const parsed = cliText(b.text)
  if (!parsed) return null
  return parsed.kind === 'text' ? { ...b, text: parsed.text } : b
}

/** Tool calls that join a ToolGroup; skills and questions have their own drawings. */
export const isPlainTool = (b: Block): b is ToolUse => b.type === 'tool_use' && b.name !== 'Skill' && b.name !== 'AskUserQuestion'
const onlyTools = (m: HistoryMessage) => m.type === 'assistant' && m.content.length > 0 && m.content.every((b) => b.type === 'tool_use')

/** The messages a chat draws: CLI context and empty turns dropped, back-to-back tool calls joined into one row. */
export function visibleMessages(messages: HistoryMessage[]) {
  const out: HistoryMessage[] = []
  for (const m of messages) {
    if (m.type === 'system') continue
    const content = (m.type === 'user' ? m.content.map(userBlock).filter((b): b is Block => b !== null) : m.content).filter(renders)
    if (content.length === 0) continue
    const next = { ...m, content }
    // Tool calls made back to back arrive as separate turns; they read better as one line.
    const prev = out[out.length - 1]
    if (prev && onlyTools(prev) && onlyTools(next)) out[out.length - 1] = { ...prev, content: [...prev.content, ...next.content] }
    else out.push(next)
  }
  return out
}

/** Lines the CLI writes into the transcript itself, such as "[Request interrupted by user]". */
export const SYSTEM_NOTE = /^\[[^\]]{3,80}\]$/

/** The text of a prompt the user typed, or undefined for commands, notes and summaries. */
export function promptText(m: HistoryMessage) {
  if (m.type !== 'user') return
  const raw = m.content.find((b) => b.type === 'text')?.text
  const cli = raw ? cliText(raw) : null
  if (cli?.kind !== 'text' || SYSTEM_NOTE.test(cli.text) || /^This session is being continued from a previous conversation/.test(cli.text)) return
  return cli.text
}

