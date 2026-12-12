import type { Block } from '@/lib/types'
import { commandHint } from '../../blocks/shell'
import type { Foreground, Shell } from '../useSessionContext'

type ToolUse = Extract<Block, { type: 'tool_use' }>

/** One command in the Terminal tab: a foreground call or a background shell, in the shape the viewer needs. */
export type Proc = {
  id: string
  title: string
  command: string
  status: Shell['status']
  meta: string
  /** Undefined while a foreground command has written nothing yet. */
  output?: string
}

/** Each state's word and dot color. */
export const STATUS = {
  running: { label: 'Running', dot: 'bg-running' },
  completed: { label: 'Done', dot: 'bg-ink-3' },
  failed: { label: 'Failed', dot: 'bg-error' },
  stopped: { label: 'Stopped', dot: 'bg-ink-3' },
} as const

function since(ms: number | undefined, now: number) {
  if (!ms) return ''
  const s = Math.max(0, Math.round((now - ms) / 1000))
  if (s < 60) return `${s}s`
  const m = Math.round(s / 60)
  return m < 60 ? `${m}m` : `${Math.floor(m / 60)}h ${m % 60}m`
}

const titleOf = (description: unknown, command: string) => (typeof description === 'string' && description ? description : commandHint(command))

/**
 * The Terminal tab's list: foreground calls still waiting for a result,
 * paired with their output files in start order, then background shells.
 * The CLI names a foreground file by task, not by call, so several at once
 * pair by order.
 * ponytail: order pairing; match on a task id if the CLI ever records one for foreground calls.
 */
export function procsOf(pending: ToolUse[], foreground: Foreground[], shells: Shell[], now = Date.now()): { running: Proc[]; ended: Proc[] } {
  const calls: Proc[] = pending.map((b, i) => {
    const command = String(b.input.command ?? '')
    const file = foreground[i]
    return { id: b.id, title: titleOf(b.input.description, command), command, status: 'running', meta: since(file?.startedAt, now) || 'Now', output: file?.outputTail }
  })
  const shell = (s: Shell): Proc => ({
    id: s.taskId,
    title: titleOf(s.description, s.command),
    command: s.command,
    status: s.status,
    meta: s.status === 'running' ? since(s.startedAt, now) : STATUS[s.status].label,
    output: s.outputTail ?? s.summary ?? '',
  })
  return {
    running: [...calls, ...shells.filter((s) => s.status === 'running').map(shell)],
    ended: shells.filter((s) => s.status !== 'running').map(shell),
  }
}
