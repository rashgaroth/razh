import { useQueries } from '@tanstack/react-query'
import { motion } from 'motion/react'
import { useEffect, useRef } from 'react'
import IconBranch from '~icons/solar/branching-paths-down-bold-duotone'
import IconRight from '~icons/solar/alt-arrow-right-bold-duotone'
import { api } from '@/lib/api'
import { cn } from '@/lib/utils'
import type { DirEntry } from './PathField'

type Listing = { path: string; parent: string | null; entries: DirEntry[] }

const ease = [0.23, 1, 0.32, 1] as const

/** Every folder from the root (home, when inside it) down to `path`. */
function chain(path: string, home: string) {
  const root = path === home || path.startsWith(`${home}/`) ? home : '/'
  const rest = path.slice(root.length).split('/').filter(Boolean)
  const out = [root]
  for (const part of rest) out.push(`${out[out.length - 1].replace(/\/$/, '')}/${part}`)
  return out
}

/** Finder-style columns: click a folder to open the next column. */
export function FolderColumns({ path, home, onPick }: { path: string; home: string; onPick: (path: string) => void }) {
  const dirs = chain(path, home)
  const scroller = useRef<HTMLDivElement>(null)
  const columns = useQueries({
    queries: dirs.map((dir) => ({
      queryKey: ['fs-list', dir],
      queryFn: () => api<Listing>(`/api/fs/list?path=${encodeURIComponent(dir)}`),
      staleTime: 15_000,
    })),
  })

  // Keep the deepest column in view as you drill down.
  useEffect(() => {
    scroller.current?.scrollTo({ left: scroller.current.scrollWidth, behavior: 'smooth' })
  }, [dirs.length])

  return (
    <div ref={scroller} className="squircle flex h-64 overflow-x-auto rounded-lg border border-hairline bg-paper">
      {columns.map((col, ci) => {
        const next = dirs[ci + 1]
        return (
          <motion.ul
            key={dirs[ci]}
            initial={{ opacity: 0, transform: 'translateX(-8px)' }}
            animate={{ opacity: 1, transform: 'translateX(0px)' }}
            transition={{ duration: 0.2, ease }}
            className="w-52 shrink-0 overflow-y-auto border-r border-hairline p-1 last:border-r-0"
            aria-label={dirs[ci]}
          >
            {col.isPending && <li className="px-2 py-1.5 text-2xs text-ink-3">Loading…</li>}
            {col.isError && <li className="px-2 py-1.5 text-2xs text-error">Cannot open this folder.</li>}
            {col.data?.entries.length === 0 && <li className="px-2 py-1.5 text-2xs text-ink-3">No folders inside.</li>}
            {col.data?.entries.map((e) => {
              const selected = e.path === next
              const current = e.path === path
              return (
                <li key={e.path}>
                  <button
                    type="button"
                    onClick={() => onPick(e.path)}
                    className={cn(
                      'pressable relative flex w-full items-center gap-1.5 rounded-md px-2 py-1 text-left text-xs',
                      selected || current ? 'text-paper' : 'hover:bg-paper-2',
                    )}
                  >
                    {(selected || current) && (
                      <motion.span
                        layoutId={`col-${ci}`}
                        transition={{ type: 'spring', duration: 0.3, bounce: 0.1 }}
                        className={cn('absolute inset-0 rounded-md', current ? 'bg-ink' : 'bg-ink-2')}
                      />
                    )}
                    <span className="relative min-w-0 flex-1 truncate">{e.name}</span>
                    {e.git && <IconBranch className="relative size-3 shrink-0 opacity-60" aria-label="Git repository" />}
                    <IconRight className="relative size-3 shrink-0 opacity-40" />
                  </button>
                </li>
              )
            })}
          </motion.ul>
        )
      })}
    </div>
  )
}
