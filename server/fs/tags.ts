import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { APP_DIR } from '../core/guard'

/**
 * Color tags on folders, like Finder's: one color per project folder, shown
 * wherever its sessions are, so sessions of different projects never look alike.
 */

/** The colors a folder can carry, in Finder's order. */
export const TAG_COLORS = ['red', 'orange', 'yellow', 'green', 'blue', 'purple', 'gray'] as const
export type TagColor = (typeof TAG_COLORS)[number]

export const isTagColor = (v: unknown): v is TagColor => TAG_COLORS.includes(v as TagColor)

/** Folder path → color, kept in one small JSON file. */
export function createFolderTags(file = join(APP_DIR, 'folder-tags.json')) {
  let tags: Record<string, TagColor> = {}
  try {
    const raw = JSON.parse(readFileSync(file, 'utf8'))
    if (raw && typeof raw === 'object') tags = Object.fromEntries(Object.entries(raw).filter((e): e is [string, TagColor] => isTagColor(e[1])))
  } catch {
    // No file yet: nothing is tagged.
  }
  return {
    all: () => tags,
    /** Tags a folder, or clears its tag with null. */
    set(path: string, color: TagColor | null) {
      const next = { ...tags }
      if (color) next[path] = color
      else delete next[path]
      tags = next
      writeFileSync(file, JSON.stringify(tags, null, 2), { mode: 0o600 })
      return tags
    },
  }
}
