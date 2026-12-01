import { Rings } from '@/components/Rings'
import { HoverCard, HoverCardContent, HoverCardTrigger } from '@/components/ui/hover-card'
import { compact, modelName } from '@/lib/format'
import { TONE_TEXT, tone } from '@/lib/meter'
import type { Provider } from '@/lib/types'
import { cn } from '@/lib/utils'
import type { ContextWindow } from './support/useSessionContext'

const ADVICE = {
  claude: {
    ok: 'Plenty of room.',
    mid: 'Filling up. Compact at a good stopping point.',
    high: 'Nearly full. Run /compact, or /clear to start fresh.',
  },
  codex: {
    ok: 'Plenty of room.',
    mid: 'Filling up. Codex compacts on its own as it nears the limit.',
    high: 'Nearly full. Start a new thread for a fresh context.',
  },
} as const

/** How full the session's context window is, as a ring; hover for the numbers. */
export function ContextRing({ window: w, provider }: { window: ContextWindow; provider: Provider }) {
  const percent = Math.min(100, (w.used / w.size) * 100)
  const t = tone(percent)
  const shown = percent < 1 ? '<1' : Math.round(percent)

  return (
    <HoverCard openDelay={150} closeDelay={100}>
      <HoverCardTrigger asChild>
        <button
          type="button"
          aria-label={`Context window ${shown}% used`}
          className="pressable flex h-6 items-center gap-1.5 rounded-full pr-2 pl-1 transition-colors duration-150 hover:bg-paper-3"
        >
          <Rings values={[percent]} size={18} stroke={3} />
          <span className="text-2xs font-medium text-ink-2 tabular">{shown}%</span>
        </button>
      </HoverCardTrigger>
      <HoverCardContent align="end" className="squircle w-64 rounded-lg border-hairline bg-paper p-3 shadow-none">
        <p className="text-2xs font-medium text-ink-3">Context window{w.model ? ` · ${modelName(w.model)}` : ''}</p>
        <p className="mt-1.5 flex items-baseline gap-1.5">
          <span className={cn('text-lg font-semibold tabular', TONE_TEXT[t])}>{shown}%</span>
          <span className="text-xs text-ink-2 tabular">
            {compact(w.used)} of {compact(w.size)} tokens
          </span>
        </p>
        <div className="mt-2 h-1 overflow-hidden rounded-full bg-hairline">
          <div
            className={cn('h-full rounded-full', t === 'ok' ? 'bg-meter-ok' : t === 'mid' ? 'bg-waiting' : 'bg-error')}
            style={{ width: `${Math.max(percent, 1)}%` }}
          />
        </div>
        <p className="mt-2 text-2xs text-ink-3 tabular">{compact(Math.max(0, w.size - w.used))} tokens left</p>
        <p className="mt-2 border-t border-hairline pt-2 text-xs text-ink-2">
          {w.compacted ? 'Just compacted; the exact size shows after the next reply.' : ADVICE[provider][t]}
        </p>
      </HoverCardContent>
    </HoverCard>
  )
}
