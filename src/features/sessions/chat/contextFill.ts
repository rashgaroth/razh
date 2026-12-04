import { useState } from 'react'

/** When the chat warns about a filling context window: amber from 60%, red from 80%. */

export const WARN_AT = 60
export const FULL_AT = 80

/** `warn` while the window is filling, `full` when it is time to compact or clear. */
export type FillLevel = 'warn' | 'full'

export function fillLevel(percent: number): FillLevel | undefined {
  return percent >= FULL_AT ? 'full' : percent >= WARN_AT ? 'warn' : undefined
}

const key = (sessionId: string) => `razh:context-warning:${sessionId}`

/**
 * The warning to show for a session, if any. Dismissing hides it for its
 * level in this tab; reaching the red level shows it again. Just after a
 * compaction the size is unknown, so nothing shows until the next reply.
 */
export function useContextFill(sessionId: string | undefined, window: { used: number; size: number; compacted?: boolean } | undefined) {
  const [dismissed, setDismissed] = useState(() => (sessionId ? sessionStorage.getItem(key(sessionId)) : null))
  const percent = window && window.size > 0 && !window.compacted ? Math.min(100, (window.used / window.size) * 100) : 0
  const level = fillLevel(percent)
  const shown = level && dismissed !== level && dismissed !== 'full' ? level : undefined
  return {
    level: shown,
    percent,
    dismiss() {
      if (!sessionId || !level) return
      sessionStorage.setItem(key(sessionId), level)
      setDismissed(level)
    },
  }
}
