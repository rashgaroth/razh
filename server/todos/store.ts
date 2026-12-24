import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { APP_DIR } from '../core/guard'

/** Per-session to-do notes: what Claude left for the user to do, kept in one JSON file and written whole on each change. */

/** One thing the user has to do themselves. */
export type Todo = { id: string; text: string; done: boolean; createdAt: number; doneAt?: number }

/** Longest item kept; anything longer is cut, a note line is not a paragraph. */
export const MAX_TEXT = 240

function load(file: string): Record<string, Todo[]> {
  try {
    const v = JSON.parse(readFileSync(file, 'utf8'))
    return v && typeof v === 'object' && !Array.isArray(v) ? v : {}
  } catch {
    return {}
  }
}

const clean = (text: string) => text.replace(/\s+/g, ' ').trim().slice(0, MAX_TEXT)

/** The to-do notes on disk; `onChange` hears which session's note changed. */
// ponytail: sessions are never pruned; drop notes of deleted sessions if this file grows.
export function createTodoStore(file = join(APP_DIR, 'todos.json'), onChange: (sessionId: string) => void = () => {}) {
  const notes = load(file)
  const save = (sessionId: string) => {
    if (notes[sessionId]?.length === 0) delete notes[sessionId]
    try {
      writeFileSync(file, JSON.stringify(notes, null, 2), { mode: 0o600 })
    } catch (err) {
      console.error('Could not save to-dos:', err)
    }
    onChange(sessionId)
  }
  const find = (sessionId: string, id: string) => notes[sessionId]?.find((t) => t.id === id)

  return {
    list: (sessionId: string): Todo[] => notes[sessionId] ?? [],
    /** Appends items; blank ones and repeats of an open item are skipped. Returns what was added. */
    add(sessionId: string, texts: string[]) {
      const note = (notes[sessionId] ??= [])
      const open = new Set(note.filter((t) => !t.done).map((t) => t.text.toLowerCase()))
      const added: Todo[] = []
      for (const raw of texts) {
        const text = clean(raw)
        if (!text || open.has(text.toLowerCase())) continue
        open.add(text.toLowerCase())
        added.push({ id: crypto.randomUUID(), text, done: false, createdAt: Date.now() })
      }
      note.push(...added)
      save(sessionId)
      return added
    },
    /** Ticks an item off or back on; undefined when there is no such item. */
    setDone(sessionId: string, id: string, done: boolean) {
      const t = find(sessionId, id)
      if (!t) return undefined
      t.done = done
      t.doneAt = done ? Date.now() : undefined
      save(sessionId)
      return t
    },
    remove(sessionId: string, id: string) {
      const note = notes[sessionId]
      const i = note?.findIndex((t) => t.id === id) ?? -1
      if (!note || i < 0) return false
      note.splice(i, 1)
      save(sessionId)
      return true
    },
    /** Carries a note over to the session a chat continues in after /clear. */
    move(from: string, to: string) {
      if (!notes[from]?.length) return
      notes[to] = [...(notes[to] ?? []), ...notes[from]!]
      delete notes[from]
      save(to)
      onChange(from)
    },
    /** Empties the note (the Clear all button, and a reset chat); returns how many items went. */
    clear(sessionId: string) {
      const gone = notes[sessionId]?.length ?? 0
      if (gone) {
        notes[sessionId] = []
        save(sessionId)
      }
      return gone
    },
    /** Drops every ticked item; returns how many went. */
    clearDone(sessionId: string) {
      const note = notes[sessionId] ?? []
      const kept = note.filter((t) => !t.done)
      const gone = note.length - kept.length
      if (gone) {
        notes[sessionId] = kept
        save(sessionId)
      }
      return gone
    },
  }
}

/** The to-do store as the rest of the server uses it. */
export type TodoStore = ReturnType<typeof createTodoStore>
