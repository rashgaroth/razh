import { AnimatePresence, motion } from 'motion/react'
import { useState } from 'react'
import IconActivity from '~icons/solar/pen-new-square-bold-duotone'
import { codeChanges } from '../blocks/changes'
import { shortPath } from '@/lib/format'
import type { Block } from '@/lib/types'
import type { FileTouch } from './fromMessages'
import { cn } from '@/lib/utils'
import { CodeChangeView } from '../blocks/CodeChange'
import { Box } from './Box'
import { HUE } from './hue'
import { BoxDialog } from './BoxDialog'

type ToolResult = Extract<Block, { type: 'tool_result' }>

const ease = [0.23, 1, 0.32, 1] as const

// A call's diff never changes, so each one is parsed once for the life of the page.
const counted = new Map<string, { added: number; removed: number }>()
function countOf(call: FileTouch['calls'][number]) {
  // A Codex call that changed several files is split per file, so the path is part of the key.
  const key = `${call.id}|${(call.input.changes as { path?: unknown }[] | undefined)?.[0]?.path ?? ''}`
  let hit = counted.get(key)
  if (!hit) {
    const changes = codeChanges(call.name, call.input)
    hit = { added: changes.reduce((n, c) => n + c.added, 0), removed: changes.reduce((n, c) => n + c.removed, 0) }
    counted.set(key, hit)
  }
  return hit
}

function Stats({ added, removed }: { added: number; removed: number }) {
  return (
    <span className="shrink-0 font-mono text-2xs tabular">
      <span className="text-diff-add">+{added}</span> <span className="text-diff-del">−{removed}</span>
    </span>
  )
}

/** Rows shown in the box; the rest open in a dialog. */
const PREVIEW = 5

type Row = FileTouch & { added: number; removed: number; created: boolean }

/**
 * Every file the session changed, newest first, with its line counts. The box
 * shows the five most recent; all of them open in a dialog. A row opens the
 * file's diffs in place, one row at a time. Loaded on demand with the diff
 * renderer.
 */
export default function ActivityBox({ touches, results, cwd }: { touches: FileTouch[]; results: Map<string, ToolResult>; cwd?: string }) {
  const [all, setAll] = useState(false)
  const rows: Row[] = touches.map((t) => {
    const counts = t.calls.map(countOf)
    return {
      ...t,
      added: counts.reduce((n, c) => n + c.added, 0),
      removed: counts.reduce((n, c) => n + c.removed, 0),
      created: t.calls[0].name === 'Write' || (t.calls[0].input.changes as { kind?: unknown }[] | undefined)?.[0]?.kind === 'add',
    }
  })
  const added = rows.reduce((n, r) => n + r.added, 0)
  const removed = rows.reduce((n, r) => n + r.removed, 0)
  const meta = `${rows.length} ${rows.length === 1 ? 'file' : 'files'}`
  const stats = <Stats added={added} removed={removed} />

  return (
    <Box icon={IconActivity} hue={HUE.changes} title="Code changes" meta={meta} end={stats}>
      <RowList rows={rows.slice(0, PREVIEW)} results={results} cwd={cwd} />
      {rows.length > PREVIEW && (
        <button
          type="button"
          onClick={() => setAll(true)}
          aria-haspopup="dialog"
          className="pressable w-full border-t border-hairline px-3 py-1.5 text-left text-2xs font-medium text-ink-3 transition-colors duration-150 hover:text-ink"
        >
          Show all {rows.length} files
        </button>
      )}
      <BoxDialog open={all} onOpenChange={setAll} icon={IconActivity} hue={HUE.changes} title="Code changes" meta={meta} end={stats}>
        <RowList rows={rows} results={results} cwd={cwd} />
      </BoxDialog>
    </Box>
  )
}

function RowList({ rows, results, cwd }: { rows: Row[]; results: Map<string, ToolResult>; cwd?: string }) {
  const [openPath, setOpenPath] = useState<string>()
  return (
    <ul className="py-1">
      {rows.map((r) => {
        const open = openPath === r.path
        const name = r.path.split('/').pop() ?? r.path
        // Inside the project, the folder reads relative to it; elsewhere, from home.
        const parent = r.path.slice(0, -name.length - 1)
        const dir = cwd && (parent === cwd || parent.startsWith(`${cwd}/`)) ? parent.slice(cwd.length + 1) || './' : shortPath(parent)
        return (
          <li key={r.path}>
            <button
              type="button"
              onClick={() => setOpenPath(open ? undefined : r.path)}
              aria-expanded={open}
              title={r.path}
              className={cn('pressable flex w-full items-center gap-2 px-3 py-1.5 text-left transition-colors duration-150 hover:bg-paper-2', open && 'bg-paper-2')}
            >
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-1.5">
                  <span className="truncate text-xs font-medium">{name}</span>
                  {r.created && <span className="shrink-0 rounded-sm bg-paper-2 px-1 text-2xs text-ink-3">new</span>}
                </span>
                <span className="block truncate font-mono text-2xs text-ink-3">
                  {dir}
                  {r.calls.length > 1 && ` · ${r.calls.length} edits`}
                  {r.failed > 0 && <span className="text-error"> · {r.failed} failed</span>}
                </span>
              </span>
              <Stats added={r.added} removed={r.removed} />
            </button>
            <AnimatePresence initial={false}>
              {open && (
                <motion.div
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: 'auto', opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  transition={{ duration: 0.22, ease }}
                  className="overflow-hidden"
                >
                  <div className="space-y-2 px-2 pt-1 pb-2">
                    {r.calls.map((c) => (
                      <CodeChangeView
                        key={c.id}
                        name={c.name}
                        input={c.input}
                        error={results.get(c.id)?.is_error ? results.get(c.id)!.content : undefined}
                        fallback={null}
                      />
                    ))}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </li>
        )
      })}
    </ul>
  )
}
