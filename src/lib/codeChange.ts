import { parseDiffFromFile, parsePatchFiles, type FileDiffMetadata } from '@pierre/diffs'

/**
 * Turns a file-editing tool call into diffs the chat can draw: Claude's Edit,
 * MultiEdit and Write, and Codex file changes (raw content for added or
 * deleted files, a unified diff for updates).
 */
export type CodeChange = {
  path: string
  diff: FileDiffMetadata
  added: number
  removed: number
  /** Claude's Edit only carries the replaced snippet, so its line numbers would not match the file. */
  snippet: boolean
}

function counted(path: string, diff: FileDiffMetadata, snippet: boolean): CodeChange {
  let added = 0
  let removed = 0
  for (const h of diff.hunks) {
    added += h.additionLines
    removed += h.deletionLines
  }
  return { path, diff, added, removed, snippet }
}

const file = (name: string, contents: string) => ({ name, contents })

function codexChange(c: { path?: unknown; kind?: unknown; diff?: unknown }): CodeChange | null {
  const path = String(c.path ?? '')
  const text = String(c.diff ?? '')
  if (c.kind === 'add') return counted(path, parseDiffFromFile(null, file(path, text)), false)
  if (c.kind === 'delete') return counted(path, parseDiffFromFile(file(path, text), null), false)
  // Updates arrive as hunks; a patch needs file headers to parse.
  const patch = /^(---|diff )/m.test(text) ? text : `--- a/${path}\n+++ b/${path}\n${text}`
  const parsed = parsePatchFiles(patch)[0]?.files[0]
  return parsed ? counted(path, { ...parsed, name: path }, false) : null
}

export function codeChanges(name: string, input: Record<string, unknown>): CodeChange[] {
  const path = String(input.file_path ?? '')
  try {
    if (Array.isArray(input.changes)) {
      return (input.changes as Record<string, unknown>[]).map(codexChange).filter((c): c is CodeChange => c !== null)
    }
    if (name === 'Write' && typeof input.content === 'string') {
      return [counted(path, parseDiffFromFile(null, file(path, input.content)), false)]
    }
    if (name === 'Edit' && typeof input.old_string === 'string') {
      return [counted(path, parseDiffFromFile(file(path, input.old_string), file(path, String(input.new_string ?? ''))), true)]
    }
    if (name === 'MultiEdit' && Array.isArray(input.edits)) {
      return (input.edits as Record<string, unknown>[]).map((e) =>
        counted(path, parseDiffFromFile(file(path, String(e.old_string ?? '')), file(path, String(e.new_string ?? ''))), true),
      )
    }
  } catch {
    // A malformed payload falls back to the plain tool row.
  }
  return []
}

/** Every file in a git patch (`git diff`, `git show`). */
export function patchChanges(patch: string): CodeChange[] {
  if (!patch.trim()) return []
  try {
    return parsePatchFiles(patch).flatMap((p) => p.files.map((f) => counted(f.name, f, false)))
  } catch {
    return []
  }
}
