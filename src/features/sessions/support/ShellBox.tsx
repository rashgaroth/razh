import { AnimatePresence, motion } from 'motion/react'
import { useState } from 'react'
import IconDown from '~icons/solar/alt-arrow-down-bold-duotone'
import IconShell from '~icons/solar/programming-bold-duotone'
import { commandHint } from '../blocks/shell'
import type { Block } from '@/lib/types'
import { cn } from '@/lib/utils'
import { Terminal } from '../blocks/Terminal'
import { Box } from './Box'
import { HUE } from './hue'

type ToolUse = Extract<Block, { type: 'tool_use' }>

export type Shell = {
  taskId: string
  toolUseId: string
  command: string
  description?: string
  startedAt?: number
  status: 'running' | 'completed' | 'failed' | 'stopped'
  summary?: string
  outputTail?: string
}

const ease = [0.23, 1, 0.32, 1] as const
const ENDED_SHOWN = 5

function since(ms?: number) {
  if (!ms) return ''
  const s = Math.max(0, Math.round((Date.now() - ms) / 1000))
  if (s < 60) return `${s}s`
  const m = Math.round(s / 60)
  return m < 60 ? `${m}m` : `${Math.floor(m / 60)}h ${m % 60}m`
}

const STATUS = {
  running: { label: 'Running', dot: 'bg-running' },
  completed: { label: 'Done', dot: 'bg-ink-3' },
  failed: { label: 'Failed', dot: 'bg-error' },
  stopped: { label: 'Stopped', dot: 'bg-ink-3' },
} as const

function Row({
  title,
  command,
  status,
  meta,
  output,
  open,
  onToggle,
}: {
  title: string
  command: string
  status: Shell['status']
  meta?: string
  output?: string
  open: boolean
  onToggle: () => void
}) {
  const running = status === 'running'
  return (
    <li>
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className="pressable flex w-full items-center gap-2 px-3 py-1.5 text-left transition-colors duration-150 hover:bg-paper-2"
      >
        <span className="relative grid size-2 shrink-0 place-items-center" aria-hidden>
          {running && <span className="absolute inset-0 rounded-full bg-running motion-safe:animate-[breathe_2.4s_var(--ease-in-out)_infinite]" />}
          <span className={cn('size-1.5 rounded-full', STATUS[status].dot)} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-xs font-medium">{title}</span>
          <span className="block truncate font-mono text-2xs text-ink-3">{commandHint(command)}</span>
        </span>
        <span className={cn('shrink-0 text-2xs tabular', status === 'failed' ? 'text-error' : 'text-ink-3')}>
          {meta ?? STATUS[status].label}
        </span>
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.2, ease }}
            className="overflow-hidden"
          >
            <div className="px-2 pb-2">
              <Terminal command={command} running={running} result={output === undefined ? undefined : { content: output, is_error: status === 'failed' }} />
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </li>
  )
}

/**
 * Shells the agent has open: background commands (servers, watchers) with
 * their live output, and the foreground command it is waiting on. Ended
 * shells fold away under the running ones.
 */
export function ShellBox({ shells, pending }: { shells: Shell[]; pending: ToolUse[] }) {
  const [openId, setOpenId] = useState<string>()
  const [showEnded, setShowEnded] = useState(false)
  const running = shells.filter((s) => s.status === 'running')
  const ended = shells.filter((s) => s.status !== 'running')

  // The newest running shell opens by itself until the user picks another.
  const open = openId ?? running[0]?.taskId
  const toggle = (id: string) => setOpenId(open === id ? '' : id)

  return (
    <Box icon={IconShell} hue={HUE.shell} title="Shell" meta={running.length + pending.length > 0 ? `${running.length + pending.length} running` : 'Nothing running'}>
      <ul className="py-1">
        {pending.map((b) => (
          <Row
            key={b.id}
            title={typeof b.input.description === 'string' ? b.input.description : 'Running now'}
            command={String(b.input.command ?? '')}
            status="running"
            meta="Now"
            open={open === b.id}
            onToggle={() => toggle(b.id)}
          />
        ))}
        {running.map((s) => (
          <Row
            key={s.taskId}
            title={s.description ?? commandHint(s.command)}
            command={s.command}
            status="running"
            meta={since(s.startedAt)}
            output={s.outputTail ?? ''}
            open={open === s.taskId}
            onToggle={() => toggle(s.taskId)}
          />
        ))}
      </ul>
      {ended.length > 0 && (
        <div className="border-t border-hairline">
          <button
            type="button"
            onClick={() => setShowEnded((v) => !v)}
            aria-expanded={showEnded}
            className="pressable flex w-full items-center gap-1.5 px-3 py-1.5 text-2xs text-ink-3 transition-colors duration-150 hover:text-ink"
          >
            <IconDown className={cn('size-3 transition-transform duration-200 ease-out', !showEnded && '-rotate-90')} aria-hidden />
            {ended.length} ended
          </button>
          {showEnded && (
            <ul className="pb-1">
              {ended.slice(0, ENDED_SHOWN).map((s) => (
                <Row
                  key={s.taskId}
                  title={s.description ?? commandHint(s.command)}
                  command={s.command}
                  status={s.status}
                  meta={s.status === 'failed' ? 'Failed' : undefined}
                  output={s.outputTail ?? s.summary ?? ''}
                  open={open === s.taskId}
                  onToggle={() => toggle(s.taskId)}
                />
              ))}
            </ul>
          )}
        </div>
      )}
    </Box>
  )
}
