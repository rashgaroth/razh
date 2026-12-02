import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useState } from 'react'
import type { Provider } from '@/lib/types'
import type { Phase } from '@/lib/ws'
import { ProviderIcon } from '@/components/ProviderIcon'

const ease = [0.23, 1, 0.32, 1] as const

/** What a tool call reads as while it runs. */
const TOOL_VERB: Record<string, string> = {
  Bash: 'Running a command',
  BashOutput: 'Reading command output',
  Read: 'Reading files',
  Edit: 'Editing',
  MultiEdit: 'Editing',
  Write: 'Writing a file',
  NotebookEdit: 'Editing a notebook',
  Grep: 'Searching the code',
  Glob: 'Finding files',
  WebFetch: 'Reading the web',
  WebSearch: 'Searching the web',
  Task: 'Running an agent',
  Agent: 'Running an agent',
  TodoWrite: 'Updating the plan',
  Skill: 'Loading a skill',
  ToolSearch: 'Finding tools',
}

function doing(p?: Phase) {
  if (!p || p.kind === 'thinking') return 'Thinking'
  if (p.kind === 'writing') return 'Writing'
  if (p.kind === 'retrying') {
    const n = p.retry?.max ? ` (${p.retry.attempt} of ${p.retry.max})` : ''
    return `${p.retry?.network ? 'Connection lost, retrying' : 'API busy, retrying'}${n}`
  }
  const tool = p.tool ?? ''
  if (tool.startsWith('mcp__')) return `Using ${tool.split('__')[1] ?? 'a tool'}`
  return TOOL_VERB[tool] ?? (tool ? `Running ${tool}` : 'Working')
}

/** "8s", "1m 04s". */
function elapsed(ms: number) {
  const s = Math.max(0, Math.floor(ms / 1000))
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, '0')}s`
}

/**
 * The running turn, said plainly: the agent's mark in motion, what it is doing
 * now (thinking, a tool, writing) and how long the turn has run. It leaves when
 * the turn settles, so its absence means the agent is done.
 */
export function Working({ provider, phase, since }: { provider: Provider; phase?: Phase; since?: number }) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [])
  const label = doing(phase)

  return (
    <div className="flex items-center gap-2 px-6 py-2" role="status" aria-live="polite">
      <span aria-hidden className={provider === 'claude' ? 'mark-claude grid size-4 place-items-center' : 'mark-codex grid size-4 place-items-center'}>
        <ProviderIcon provider={provider} className="size-4" />
      </span>
      <span className="relative flex items-baseline gap-1.5 text-xs">
        <AnimatePresence mode="popLayout" initial={false}>
          <motion.span
            key={label}
            initial={{ opacity: 0, filter: 'blur(2px)', transform: 'translateY(3px)' }}
            animate={{ opacity: 1, filter: 'blur(0px)', transform: 'translateY(0px)' }}
            exit={{ opacity: 0, filter: 'blur(2px)', transform: 'translateY(-3px)', transition: { duration: 0.1 } }}
            transition={{ duration: 0.18, ease }}
            className="font-medium text-ink-2"
          >
            {label}
          </motion.span>
        </AnimatePresence>
        {/* The clock ticks every second, so screen readers hear only the label. */}
        {since !== undefined && <span aria-hidden className="text-2xs text-ink-3 tabular">{elapsed(now - since)}</span>}
      </span>
    </div>
  )
}
