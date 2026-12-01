import { useQuery } from '@tanstack/react-query'
import IconClaude from '~icons/simple-icons/claude'
import IconCodex from '~icons/simple-icons/openai'
import { Rings } from '@/components/Rings'
import { HoverCard, HoverCardContent, HoverCardTrigger } from '@/components/ui/hover-card'
import { api } from '@/lib/api'
import { TONE_TEXT, resetAt, tone, until } from '@/lib/meter'
import { cn } from '@/lib/utils'

type Window = { percent: number; resetsAt?: number }
type ProviderLimits = { plan?: string; fiveHour?: Window; weekly?: Window; error?: string }
type Limits = { claude: ProviderLimits; codex: ProviderLimits; at: number }

const PROVIDERS = [
  { key: 'claude', name: 'Claude Code', Icon: IconClaude, iconClass: 'text-claude' },
  { key: 'codex', name: 'Codex', Icon: IconCodex, iconClass: 'text-codex' },
] as const

const plan = (p?: string) => (p ? p[0].toUpperCase() + p.slice(1) : undefined)

function Row({ label, w }: { label: string; w?: Window }) {
  if (!w) {
    return (
      <div className="py-2">
        <p className="text-xs font-medium">{label}</p>
        <p className="text-2xs text-ink-3">Not reported for this plan.</p>
      </div>
    )
  }
  const t = tone(w.percent)
  return (
    <div className="py-2">
      <div className="flex items-baseline gap-2">
        <p className="flex-1 text-xs font-medium">{label}</p>
        <p className={cn('text-sm font-semibold tabular', TONE_TEXT[t])}>{Math.round(w.percent)}%</p>
      </div>
      <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-hairline">
        <div
          className={cn('h-full rounded-full', t === 'ok' ? 'bg-meter-ok' : t === 'mid' ? 'bg-waiting' : 'bg-error')}
          style={{ width: `${Math.max(w.percent, 1)}%` }}
        />
      </div>
      <p className="mt-1.5 flex justify-between text-2xs text-ink-3 tabular">
        <span>
          {Math.round(w.percent)}% used · {Math.max(0, 100 - Math.round(w.percent))}% left
        </span>
        {w.resetsAt && (
          <span>
            Resets {resetAt(w.resetsAt)} · in {until(w.resetsAt)}
          </span>
        )}
      </p>
    </div>
  )
}

/**
 * Plan usage for Claude Code and Codex at the foot of the rail: per provider,
 * the outer ring is the 5-hour window and the inner ring the week. Hovering
 * gives the percentages and when each window resets.
 */
export function UsageRings() {
  const limits = useQuery({
    queryKey: ['limits'],
    queryFn: () => api<Limits>('/api/limits'),
    refetchInterval: 120_000,
    staleTime: 60_000,
  })
  if (!limits.data) return null

  return (
    <div className="mb-1 flex flex-col items-center gap-1.5">
      {PROVIDERS.map(({ key, name, Icon, iconClass }) => {
        const l = limits.data[key]
        const label = l.error
          ? `${name}: usage unavailable`
          : `${name}: ${l.fiveHour ? `${Math.round(l.fiveHour.percent)}% of 5-hour limit` : ''}${l.weekly ? `, ${Math.round(l.weekly.percent)}% of weekly limit` : ''}`
        return (
          <HoverCard key={key} openDelay={150} closeDelay={100}>
            <HoverCardTrigger asChild>
              <button type="button" aria-label={label} className="pressable grid size-10 place-items-center rounded-lg transition-colors duration-150 hover:bg-paper-3">
                <Rings values={[l.fiveHour?.percent, l.weekly?.percent]} size={34} stroke={3} gap={2}>
                  <Icon className={cn('size-3.5', l.error ? 'text-ink-3' : iconClass)} />
                </Rings>
              </button>
            </HoverCardTrigger>
            <HoverCardContent side="right" align="end" sideOffset={10} className="squircle w-72 rounded-lg border-hairline bg-paper p-3 shadow-none">
              <p className="flex items-center gap-1.5 text-xs font-medium">
                <Icon className={cn('size-3.5', iconClass)} />
                {name}
                {plan(l.plan) && <span className="rounded-full bg-paper-2 px-1.5 py-0.5 text-2xs font-medium text-ink-3">{plan(l.plan)}</span>}
              </p>
              {l.error ? (
                <p className="mt-2 text-2xs text-ink-3">Could not read usage. {l.error}</p>
              ) : (
                <div className="mt-1 divide-y divide-hairline">
                  <Row label="5-hour window" w={l.fiveHour} />
                  <Row label="Weekly" w={l.weekly} />
                </div>
              )}
              <p className="mt-1 text-2xs text-ink-3">Outer ring: 5 hours. Inner ring: the week.</p>
            </HoverCardContent>
          </HoverCard>
        )
      })}
    </div>
  )
}
