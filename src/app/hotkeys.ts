/**
 * The app's global shortcuts: one table that the shell matches key presses
 * against and the command palette lists, so the two never disagree.
 */

export type HotkeyId = 'palette' | 'git' | 'session-panel' | 'terminal-panel' | 'schedules' | 'find' | 'search-sessions'

export type Hotkey = {
  id: HotkeyId
  label: string
  /** The key with ⌘, and ⇧ when `shift`. */
  key: string
  shift?: boolean
}

export const HOTKEYS: Hotkey[] = [
  { id: 'palette', label: 'Command palette', key: 'k' },
  { id: 'find', label: 'Find in this session', key: 'f' },
  { id: 'search-sessions', label: 'Search sessions', key: 'f', shift: true },
  { id: 'git', label: 'Git panel', key: 'g' },
  { id: 'session-panel', label: 'Session panel', key: 's' },
  { id: 'terminal-panel', label: 'Terminal panel', key: 'j' },
  { id: 'schedules', label: 'Schedules', key: 's', shift: true },
]

/** The shortcut a key press means: ⌘ (or Ctrl) with the key, Shift as listed, never Option. */
export function hotkeyFor(e: Pick<KeyboardEvent, 'key' | 'metaKey' | 'ctrlKey' | 'shiftKey' | 'altKey'>): HotkeyId | undefined {
  if (!(e.metaKey || e.ctrlKey) || e.altKey) return undefined
  const key = e.key.toLowerCase()
  return HOTKEYS.find((h) => h.key === key && !!h.shift === e.shiftKey)?.id
}

/** "⌘⇧F", for menus and hints. */
export const keysOf = (id: HotkeyId) => {
  const h = HOTKEYS.find((x) => x.id === id)!
  return `⌘${h.shift ? '⇧' : ''}${h.key.toUpperCase()}`
}
