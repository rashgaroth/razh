import { cliText } from '@/features/sessions/chat/cliText'
import type { Block, HistoryMessage } from '@/lib/types'

/**
 * An agent's chat read as a messenger: what Dwi wrote, what the agent said,
 * the images it shared, and a line for each automatic update about a task it
 * handed out. Tool calls, their output, thinking and CLI notes stay out.
 */

/** An image in a line, the shape the session's image chips take. */
export type ChatImage = { id?: string; url?: string; name: string }

/** One line of the messenger. `first` marks the agent's first message after someone else's, where its name shows. */
export type Line =
  | { kind: 'me'; id: string; text: string; images: ChatImage[]; documents: { title?: string; text?: string }[] }
  | { kind: 'agent'; id: string; text: string; images: ChatImage[]; first: boolean }
  | { kind: 'update'; id: string; title: string; agent: string; status: string }

/** The tool an agent shows Dwi an image with. */
const SHARE = 'mcp__team__share_image'

const UPDATE = /^<team-update task="[^"]*" agent="([^"]*)" status="([^"]*)">([^<]*)<\/team-update>/

/** Drops the CLI's "[Image #N]" markers: the images show under the text. */
const unmark = (text: string) => text.replace(/\[Image #\d+\]/g, '').trim()

/** What Dwi wrote in one turn, as the messenger shows it; null for a turn that only carries tool output or CLI notes. */
function mine(m: HistoryMessage): Line | null {
  const texts: string[] = []
  const images: ChatImage[] = []
  const documents: { title?: string; text?: string }[] = []
  for (const b of m.content) {
    if (b.type === 'text') {
      const parsed = cliText(b.text)
      if (parsed?.kind === 'text') texts.push(unmark(parsed.text))
      // A skill or command Dwi typed reads as what was typed.
      else if (parsed?.kind === 'command') texts.push(`${parsed.name} ${parsed.args}`.trim())
    } else if (b.type === 'image') images.push({ id: b.id, url: b.url, name: `Image ${images.length + 1}` })
    else if (b.type === 'document') documents.push({ title: b.title, text: b.text })
  }
  const text = texts.filter(Boolean).join('\n\n')
  return text || images.length || documents.length ? { kind: 'me', id: m.uuid, text, images, documents } : null
}

/** An automatic update the server sends a chat about a task it handed out, or undefined for anything else. */
export function updateOf(content: Block[]) {
  const first = content[0]
  const match = first?.type === 'text' ? first.text.match(UPDATE) : null
  return match ? { agent: match[1]!, status: match[2]!, title: match[3]! } : undefined
}

/** The messenger's lines for a chat's messages, oldest first. */
export function chatLines(messages: HistoryMessage[]): Line[] {
  const lines: Line[] = []
  const shares = new Set<string>()
  const push = (line: Line) => lines.push(line)
  const agentLine = (id: string, text: string, images: ChatImage[]) =>
    push({ kind: 'agent', id, text, images, first: lines[lines.length - 1]?.kind !== 'agent' })

  for (const m of messages) {
    if (m.type === 'assistant') {
      m.content.forEach((b, i) => {
        if (b.type === 'tool_use' && b.name === SHARE) shares.add(b.id)
        if (b.type === 'text' && b.text.trim()) agentLine(`${m.uuid}:${i}`, b.text.trim(), [])
        if (b.type === 'image') agentLine(`${m.uuid}:${i}`, '', [{ id: b.id, url: b.url, name: 'Image' }])
      })
      continue
    }
    if (m.type !== 'user') continue
    const update = updateOf(m.content)
    if (update) {
      push({ kind: 'update', id: m.uuid, ...update })
      continue
    }
    // A shared image arrives in the result of the call that shared it.
    const shared = m.content.flatMap((b) => (b.type === 'tool_result' && shares.has(b.tool_use_id) && !b.is_error ? (b.images ?? []) : []))
    if (shared.length)
      agentLine(
        m.uuid,
        '',
        shared.map((id, i) => ({ id, name: `Image ${i + 1}` })),
      )
    if (m.content.some((b) => b.type === 'tool_result')) continue
    const line = mine(m)
    if (line) push(line)
  }
  return lines
}

/** How an update names the state a task reached. */
export const UPDATE_STATUS: Record<string, string> = {
  review: 'is done, ready for your review',
  failed: 'failed',
  waiting: 'needs your approval',
}
