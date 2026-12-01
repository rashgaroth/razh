import { AnimatePresence, motion } from 'motion/react'
import { lazy, Suspense, useId, useState } from 'react'
import IconDown from '~icons/solar/alt-arrow-down-bold-duotone'
import { isCodeChangeTool } from '@/lib/codeChangeTools'
import { shortPath } from '@/lib/format'
import { commandHint } from '@/lib/shell'
import type { Block } from '@/lib/types'
import { cn } from '@/lib/utils'
import { Terminal } from './Terminal'

type ToolUse = Extract<Block, { type: 'tool_use' }>
type ToolResult = Extract<Block, { type: 'tool_result' }>

const ease = [0.23, 1, 0.32, 1] as const

// The diff renderer (Shiki plus @pierre/diffs) loads on the first edit a session shows.
const CodeChangeView = lazy(() => import('./CodeChange').then((m) => ({ default: m.CodeChangeView })))
const ChangeStats = lazy(() => import('./CodeChange').then((m) => ({ default: m.ChangeStats })))

/** How each tool reads in the group summary: "Ran 3 commands, read 1 file". */
const VERBS: Record<string, [verb: string, noun: string]> = {
  Bash: ['ran', 'command'],
  Read: ['read', 'file'],
  Edit: ['edited', 'file'],
  MultiEdit: ['edited', 'file'],
  Write: ['wrote', 'file'],
  NotebookEdit: ['edited', 'notebook'],
  Grep: ['searched', 'pattern'],
  Glob: ['listed', 'pattern'],
  WebFetch: ['fetched', 'page'],
  WebSearch: ['searched the web', 'time'],
  Agent: ['ran', 'agent'],
  Task: ['ran', 'agent'],
}

function summary(blocks: ToolUse[]) {
  const parts = new Map<string, number>()
  for (const b of blocks) {
    const [verb, noun] = VERBS[b.name] ?? ['used', b.name]
    const key = `${verb}\u0000${noun}`
    parts.set(key, (parts.get(key) ?? 0) + 1)
  }
  const text = [...parts]
    .map(([key, n]) => {
      const [verb, noun] = key.split('\u0000')
      if (verb === 'used') return `used ${noun}${n > 1 ? ` ${n}×` : ''}`
      return `${verb} ${n} ${noun}${n === 1 ? '' : 's'}`
    })
    .join(', ')
  return text.charAt(0).toUpperCase() + text.slice(1)
}

const base = (p: string) => p.split('/').filter(Boolean).pop() ?? p

/** The few words that tell calls apart: the command, the file, the pattern, the page. */
function hint(b: ToolUse): string {
  const i = b.input
  const str = (k: string) => (typeof i[k] === 'string' ? (i[k] as string) : '')
  if (b.name === 'Bash') return commandHint(str('command'))
  if (str('file_path')) return b.name.includes('Edit') || b.name === 'Write' || b.name === 'Read' ? base(str('file_path')) : shortPath(str('file_path'))
  if (str('notebook_path')) return base(str('notebook_path'))
  if (str('pattern')) return str('pattern')
  if (str('url')) {
    try {
      return new URL(str('url')).host
    } catch {
      return str('url')
    }
  }
  return str('query') || str('description') || str('prompt').slice(0, 60)
}

function Detail({ block, result }: { block: ToolUse; result?: ToolResult }) {
  const input = block.input
  const raw = (
    <pre className="max-h-80 overflow-auto rounded-md bg-paper-2 p-2.5 text-2xs whitespace-pre-wrap text-ink-2">
      {JSON.stringify(input, null, 2)}
      {result && `\n\n── result ──\n${result.content}`}
    </pre>
  )
  if (isCodeChangeTool(block.name)) {
    return (
      <Suspense fallback={<div className="h-16 rounded-lg bg-paper-2" />}>
        <CodeChangeView name={block.name} input={input} error={result?.is_error ? result.content : undefined} fallback={raw} />
      </Suspense>
    )
  }
  if (block.name === 'Bash' && typeof input.command === 'string') return <Terminal command={input.command} result={result} />
  return raw
}

function Chip({
  block,
  result,
  open,
  panelId,
  onToggle,
}: {
  block: ToolUse
  result?: ToolResult
  open: boolean
  panelId: string
  onToggle: () => void
}) {
  const failed = result?.is_error ?? false
  const text = hint(block)
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={open}
      aria-controls={open ? panelId : undefined}
      className={cn(
        'pressable inline-flex max-w-full items-center gap-1.5 rounded-full py-0.5 pr-2.5 pl-2 text-2xs transition-colors duration-150',
        open ? 'bg-ink text-paper' : 'bg-paper-2 text-ink hover:bg-paper-3',
      )}
    >
      {/* Hollow while no result is recorded: still running, or cut off by an interrupt. */}
      <span
        className={cn(
          'size-1.5 shrink-0 rounded-full',
          !result ? 'border border-current opacity-50' : failed ? 'bg-error' : open ? 'bg-paper/60' : 'bg-ink-3',
        )}
      />
      <span className="shrink-0 font-medium">{block.name === 'Bash' ? '$' : block.name}</span>
      {text && <span className={cn('max-w-[34ch] truncate font-mono', open ? 'text-paper/75' : 'text-ink-3')}>{text}</span>}
      {isCodeChangeTool(block.name) && !open && (
        <Suspense fallback={null}>
          <ChangeStats name={block.name} input={block.input} />
        </Suspense>
      )}
    </button>
  )
}

/** Runs this long fold behind an "N actions" line; shorter ones show their chips right away. */
const FOLD_AT = 3

/**
 * Tool calls made back to back, drawn as one line: a plain-language summary and
 * a chip per call. Long runs fold behind "N actions" until opened. A chip opens
 * its call below (terminal, diff or raw input); one is open at a time.
 */
export function ToolGroup({ blocks, results }: { blocks: ToolUse[]; results: Map<string, ToolResult> }) {
  const [openId, setOpenId] = useState<string>()
  const [expanded, setExpanded] = useState(false)
  const panelId = useId()
  const listId = useId()
  const open = blocks.find((b) => b.id === openId)
  const folds = blocks.length >= FOLD_AT
  const failed = blocks.filter((b) => results.get(b.id)?.is_error).length
  const pending = blocks.some((b) => !results.has(b.id))
  const chips = blocks.map((b) => (
    <Chip
      key={b.id}
      block={b}
      result={results.get(b.id)}
      open={b.id === openId}
      panelId={panelId}
      onToggle={() => setOpenId((cur) => (cur === b.id ? undefined : b.id))}
    />
  ))

  if (folds) {
    return (
      <div className="my-1">
        <button
          type="button"
          onClick={() => {
            setExpanded((v) => !v)
            setOpenId(undefined)
          }}
          aria-expanded={expanded}
          aria-controls={listId}
          className="pressable group -mx-1.5 flex max-w-full items-center gap-1.5 rounded-md px-1.5 py-0.5 text-2xs transition-colors duration-150 hover:bg-paper-2"
        >
          <IconDown
            aria-hidden
            className={cn('size-3 shrink-0 text-ink-3 transition-transform duration-200 ease-out', !expanded && '-rotate-90')}
          />
          <span className="shrink-0 font-medium text-ink tabular">{blocks.length} actions</span>
          <span className="truncate text-ink-3">{summary(blocks)}</span>
          {failed > 0 && <span className="shrink-0 font-medium text-error tabular">{failed} failed</span>}
          {/* Hollow while a call has no result: still running, or cut off by an interrupt. */}
          {pending && <span aria-label="Not finished" className="size-1.5 shrink-0 rounded-full border border-ink-3" />}
        </button>
        <AnimatePresence initial={false}>
          {expanded && (
            <motion.div
              id={listId}
              initial={{ height: 0, opacity: 0, overflow: 'hidden' }}
              animate={{ height: 'auto', opacity: 1, transitionEnd: { overflow: 'visible' } }}
              exit={{ height: 0, opacity: 0, overflow: 'hidden' }}
              transition={{ duration: 0.22, ease }}
            >
              <div className="flex flex-wrap items-center gap-1 pt-1" role="group" aria-label={summary(blocks)}>
                {chips}
              </div>
              <Panel open={open} panelId={panelId} results={results} />
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    )
  }

  return (
    <div className="my-1">
      <div className="flex flex-wrap items-center gap-1" role="group" aria-label={summary(blocks)}>
        <span className="mr-1 text-2xs text-ink-3">{summary(blocks)}</span>
        {chips}
      </div>
      <Panel open={open} panelId={panelId} results={results} />
    </div>
  )
}

function Panel({ open, panelId, results }: { open?: ToolUse; panelId: string; results: Map<string, ToolResult> }) {
  return (
    <AnimatePresence initial={false} mode="popLayout">
      {open && (
        <motion.div
          key={open.id}
          id={panelId}
          initial={{ opacity: 0, transform: 'translateY(-4px)' }}
          animate={{ opacity: 1, transform: 'translateY(0px)' }}
          exit={{ opacity: 0, transition: { duration: 0.1 } }}
          transition={{ duration: 0.18, ease }}
          className="mt-1.5"
        >
          <Detail block={open} result={results.get(open.id)} />
        </motion.div>
      )}
    </AnimatePresence>
  )
}
