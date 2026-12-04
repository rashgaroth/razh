import { useVirtualizer } from '@tanstack/react-virtual'
import { useMemo, useRef, useState } from 'react'
import IconUp from '~icons/solar/arrow-up-linear'
import IconTag from '~icons/solar/tag-bold-duotone'
import IconHistory from '~icons/solar/history-bold-duotone'
import { EmptyState } from '@/components/EmptyState'
import { patchChanges } from '../../blocks/changes'
import { timeAgo } from '@/lib/format'
import { layoutGraph, type GraphLine, type GraphRow } from './graph'
import { cn } from '@/lib/utils'
import { CodeChangesView } from '../../blocks/CodeChange'
import { gitError, useCommitDiff, useLog, type Commit, type GitStatus } from './model'

const ROW = 46
const MID = ROW / 2
const LANE = 12
// ponytail: lanes past the tenth are clipped; widen when a repo needs it.
const MAX_LANES = 10
const MAX_FILES = 20
const x = (i: number) => 7 + i * LANE

/**
 * Every branch's commits in one list, newest first, with the graph drawn
 * beside them. HEAD's first-parent line is ink, other lanes quiet. A row
 * opens the commit: its message and its diff against the first parent.
 */
export function HistoryTab({ repo, status }: { repo: string; status?: GitStatus }) {
  const log = useLog(repo, status)
  const data = log.data
  const commits = useMemo(() => data?.commits ?? [], [data])
  const graph = useMemo(() => layoutGraph(commits, data?.head), [commits, data?.head])
  const width = x(Math.min(MAX_LANES, Math.max(1, ...graph.map((g) => g.width))) - 1) + 7
  const [openSha, setOpenSha] = useState<string>()
  const scrollRef = useRef<HTMLDivElement>(null)
  const virtualizer = useVirtualizer({
    count: commits.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => ROW,
    overscan: 12,
    getItemKey: (i) => commits[i].sha,
  })

  if (log.isError) return <p className="px-4 py-5 text-2xs whitespace-pre-line text-error">{gitError(log.error)}</p>
  if (log.isPending) return <div className="flex-1" />
  if (commits.length === 0)
    return (
      <EmptyState icon={IconHistory} hue={225} title="No commits yet">
        The first commit on this branch shows here.
      </EmptyState>
    )

  return (
    <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto pt-2">
      <ul className="relative" style={{ height: virtualizer.getTotalSize() + (log.data?.truncated ? 40 : 8) }}>
        {virtualizer.getVirtualItems().map((item) => {
          const c = commits[item.index]
          return (
            <li
              key={item.key}
              ref={virtualizer.measureElement}
              data-index={item.index}
              className="absolute inset-x-0 top-0"
              style={{ transform: `translateY(${item.start}px)` }}
            >
              <CommitRow
                repo={repo}
                commit={c}
                row={graph[item.index]}
                width={width}
                open={openSha === c.sha}
                onToggle={() => setOpenSha(openSha === c.sha ? undefined : c.sha)}
              />
            </li>
          )
        })}
        {log.data?.truncated && (
          <li className="absolute inset-x-0 px-4 py-3 text-2xs text-ink-3" style={{ top: virtualizer.getTotalSize() }}>
            Showing the newest {commits.length} commits.
          </li>
        )}
      </ul>
    </div>
  )
}

function CommitRow({ repo, commit, row, width, open, onToggle }: { repo: string; commit: Commit; row: GraphRow; width: number; open: boolean; onToggle: () => void }) {
  return (
    <div className={cn('flex pl-2 transition-colors duration-150 hover:bg-paper-2', open && 'bg-paper-2')}>
      <Graph row={row} width={width} merge={commit.parents.length > 1} head={commit.refs.some((r) => r.head)} />
      <div className="min-w-0 flex-1 pr-3">
        <button type="button" onClick={onToggle} aria-expanded={open} className="flex w-full flex-col justify-center gap-0.5 text-left" style={{ height: ROW }}>
          <span className="flex items-center gap-1.5">
            <span className="min-w-0 flex-1 truncate text-xs font-medium">{commit.subject}</span>
            {commit.unpushed && (
              <span className="shrink-0 text-ink-3" aria-label="Not pushed yet">
                <IconUp className="size-3" />
              </span>
            )}
          </span>
          <span className="flex min-w-0 items-center gap-1 text-2xs text-ink-3">
            {commit.refs.map((r) => (
              <RefChip key={`${r.kind}:${r.name}`} r={r} />
            ))}
            <span className="min-w-0 truncate">
              {commit.author} · {timeAgo(commit.time * 1000)}
            </span>
          </span>
        </button>
        {open && <CommitDetail repo={repo} sha={commit.sha} />}
      </div>
    </div>
  )
}

/** The current branch is an ink pill (selection is inversion); others stay quiet. */
function RefChip({ r }: { r: Commit['refs'][number] }) {
  return (
    <span
      className={cn(
        'flex max-w-28 shrink-0 items-center gap-0.5 rounded-sm px-1 font-mono leading-4',
        r.head ? 'bg-ink text-paper' : r.kind === 'local' ? 'bg-paper-3 text-ink-2' : 'text-ink-3 ring-1 ring-hairline ring-inset',
      )}
    >
      {r.kind === 'tag' && <IconTag className="size-2.5 shrink-0" />}
      <span className="truncate">{r.name}</span>
    </span>
  )
}

function CommitDetail({ repo, sha }: { repo: string; sha: string }) {
  const diff = useCommitDiff(repo, sha)
  const changes = useMemo(() => patchChanges(diff.data?.patch ?? ''), [diff.data?.patch])
  const body = diff.data?.message?.split('\n').slice(1).join('\n').trim()
  return (
    <div className="space-y-2 pb-3">
      <p className="font-mono text-2xs text-ink-3 select-all">{sha.slice(0, 12)}</p>
      {body && <p className="text-xs whitespace-pre-wrap text-ink-2">{body}</p>}
      {diff.isPending && <div className="squircle h-16 rounded-lg bg-paper-3/60" />}
      {diff.isError && <p className="text-2xs text-error">{gitError(diff.error)}</p>}
      {changes.length > 0 && <CodeChangesView changes={changes.slice(0, MAX_FILES)} />}
      {changes.length > MAX_FILES && <p className="text-2xs text-ink-3">{changes.length - MAX_FILES} more files not shown.</p>}
      {diff.data?.truncated && <p className="text-2xs text-ink-3">Diff cut at 1 MB.</p>}
    </div>
  )
}

const curve = (l: GraphLine, y1: number, y2: number) =>
  l.from === l.to ? `M${x(l.from)} ${y1}V${y2}` : `M${x(l.from)} ${y1}C${x(l.from)} ${(y1 + y2) / 2} ${x(l.to)} ${(y1 + y2) / 2} ${x(l.to)} ${y2}`

/**
 * One row of the graph. The top part is a fixed row height; when the row opens
 * taller, a stretched strip continues every lane that leaves through the bottom.
 */
function Graph({ row, width, merge, head }: { row: GraphRow; width: number; merge: boolean; head: boolean }) {
  const stroke = (hot: boolean) => (hot ? 'var(--ink)' : 'var(--ink-3)')
  const lines = (ls: GraphLine[], y1: number, y2: number) =>
    ls.map((l, i) => <path key={i} d={curve(l, y1, y2)} fill="none" stroke={stroke(l.hot)} strokeWidth={l.hot ? 1.75 : 1.25} strokeOpacity={l.hot ? 1 : 0.7} />)
  const below = [...new Map(row.bottom.map((l) => [l.to, l])).values()]
  const cx = x(row.col)

  return (
    <div aria-hidden className="relative shrink-0 self-stretch" style={{ width }}>
      <svg width={width} height={ROW} className="block overflow-hidden">
        {lines(row.top, 0, MID)}
        {lines(row.bottom, MID, ROW)}
        {head && <circle cx={cx} cy={MID} r={6} fill="none" stroke="var(--ink)" strokeWidth={1.25} />}
        <circle cx={cx} cy={MID} r={3.5} fill={merge ? 'var(--paper)' : stroke(row.hot)} stroke={stroke(row.hot)} strokeWidth={merge ? 1.5 : 0} />
      </svg>
      <svg width={width} height="100%" preserveAspectRatio="none" viewBox={`0 0 ${width} 1`} className="absolute inset-x-0 bottom-0" style={{ top: ROW }}>
        {below.map((l) => (
          <path
            key={l.to}
            d={`M${x(l.to)} 0V1`}
            stroke={stroke(l.hot)}
            strokeWidth={l.hot ? 1.75 : 1.25}
            strokeOpacity={l.hot ? 1 : 0.7}
            vectorEffect="non-scaling-stroke"
          />
        ))}
      </svg>
    </div>
  )
}
