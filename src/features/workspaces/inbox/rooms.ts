import type { InboxMessage } from '../model'

/** One chat the inbox heard from (a WhatsApp group, or the test messages), as the room list shows it. */
export type Room = {
  id: string
  name: string
  /** Oldest first, as a chat reads. */
  messages: InboxMessage[]
  last: InboxMessage
  /** Messages still waiting for a pass, or being sorted now. */
  toSort: number
  /** Messages a pass could not sort. */
  failed: number
}

/** The inbox (newest first, as the server sends it) as rooms, the most recent first. */
export function roomsOf(inbox: InboxMessage[]): Room[] {
  const byChat = new Map<string, InboxMessage[]>()
  for (const m of inbox) byChat.set(m.chatId, [...(byChat.get(m.chatId) ?? []), m])
  return [...byChat.entries()]
    .map(([id, newest]) => {
      const messages = [...newest].sort((a, b) => a.receivedAt - b.receivedAt)
      const last = messages[messages.length - 1]!
      return {
        id,
        // The newest message carries the group's current name.
        name: newest.find((m) => m.chatName)?.chatName ?? id,
        messages,
        last,
        toSort: messages.filter((m) => m.state === 'pending' || m.state === 'processing').length,
        failed: messages.filter((m) => m.state === 'error').length,
      }
    })
    .sort((a, b) => b.last.receivedAt - a.last.receivedAt)
}

/** Messages split by calendar day, so the chat can label each day once. */
export function byDay(messages: InboxMessage[]): { day: number; messages: InboxMessage[] }[] {
  const days: { day: number; messages: InboxMessage[] }[] = []
  for (const m of messages) {
    const day = new Date(m.receivedAt).setHours(0, 0, 0, 0)
    const open = days[days.length - 1]
    if (open?.day === day) open.messages.push(m)
    else days.push({ day, messages: [m] })
  }
  return days
}

/** A day as a chat labels it: Today, Yesterday, a weekday within the week, else the date. */
export function dayLabel(day: number, now = Date.now()) {
  const today = new Date(now).setHours(0, 0, 0, 0)
  const ago = Math.round((today - day) / 86_400_000)
  if (ago === 0) return 'Today'
  if (ago === 1) return 'Yesterday'
  const date = new Date(day)
  if (ago < 7) return date.toLocaleDateString('en', { weekday: 'long' })
  return date.toLocaleDateString('en', { day: 'numeric', month: 'short', year: date.getFullYear() === new Date(now).getFullYear() ? undefined : 'numeric' })
}

/**
 * Whether a message starts a new run in the chat: another sender, or a gap
 * of five minutes. A run shows its sender's name once.
 */
export function startsRun(m: InboxMessage, before?: InboxMessage) {
  return !before || before.sender !== m.sender || m.receivedAt - before.receivedAt > 5 * 60_000
}
