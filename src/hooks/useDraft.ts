import { useState } from 'react'

/**
 * Local text for a field that saves on blur: follows the saved value when it
 * changes elsewhere (another tab, the server), and otherwise keeps what is typed.
 */
export function useDraft(saved: string) {
  const [draft, setDraft] = useState(saved)
  const [from, setFrom] = useState(saved)
  if (from !== saved) {
    setFrom(saved)
    setDraft(saved)
  }
  return [draft, setDraft] as const
}
