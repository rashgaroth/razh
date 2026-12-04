import { useQuery } from '@tanstack/react-query'
import { AnimatePresence, motion } from 'motion/react'
import { useMemo, useState } from 'react'
import IconChart from '~icons/solar/chart-2-bold-duotone'
import { EmptyState } from '@/components/EmptyState'
import { Segmented } from '@/components/Segmented'
import { ProviderIcon } from '@/components/ProviderIcon'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { api } from '@/lib/api'
import { compact, modelName, projectName, shortPath, timeAgo, usd } from '@/lib/format'
import type { Provider, SessionRow } from '@/lib/types'
import { cn } from '@/lib/utils'
import { DailyChart, type DailyRow } from './DailyChart'

type Totals = { input: number; output: number; cacheWrite: number; cacheRead: number; cost: number; unpriced: number; responses: number }

type Report = {
  from: number
  totals: Totals & { sessions: number }
  daily: DailyRow[]
  byModel: (Totals & { model: string; provider: Provider })[]
  byProject: (Totals & { cwd: string | null; sessions: number })[]
  topSessions: (Totals & { sessionId: string; provider: Provider; cwd: string | null; first: number; last: number })[]
}

type Range = '7' | '30' | '90' | 'all'
type Source = 'all' | Provider

const SOURCES: { value: Source; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'claude', label: 'Claude' },
  { value: 'codex', label: 'Codex' },
]

/** Codex dollars are estimates at OpenAI API list prices; they carry a ≈ wherever they appear. */
const money = (n: number, estimate: boolean) => `${estimate ? '≈ ' : ''}${usd(n)}`

const RANGES: { value: Range; label: string }[] = [
  { value: '7', label: '7 days' },
  { value: '30', label: '30 days' },
  { value: '90', label: '90 days' },
  { value: 'all', label: 'All time' },
]

const ease = [0.23, 1, 0.32, 1] as const
const tokensOf = (t: Totals) => t.input + t.output + t.cacheWrite + t.cacheRead

function BarList({
  title,
  rows,
  ready,
}: {
  title: string
  /** The range has loaded, so an empty list means no usage rather than not yet known. */
  ready: boolean
  rows: { key: string; label: string; sub?: string; value: number; detail: string; estimate?: boolean; unpriced?: boolean }[]
}) {
  const max = Math.max(0, ...rows.map((r) => r.value))
  return (
    <section>
      <h2 className="pb-2 text-2xs font-medium tracking-wide text-ink-3 uppercase">{title}</h2>
      {ready && rows.length === 0 && <EmptyState icon={IconChart} hue={225} title="No usage in this range" />}
      <ul className="space-y-1">
        {rows.map((r, i) => (
          <Tooltip key={r.key}>
            <TooltipTrigger asChild>
          <li tabIndex={0} className="group relative grid grid-cols-[1fr_5.5rem] items-center gap-x-3 rounded-md px-2 py-1.5 outline-none hover:bg-paper-2 focus-visible:bg-paper-2">
            <div className="min-w-0">
              <p className="truncate text-xs font-medium">{r.label}</p>
              {r.sub && <p className="truncate font-mono text-2xs text-ink-3">{r.sub}</p>}
              <div className="mt-1 h-1.5 rounded-full bg-paper-3">
                <motion.div
                  className="h-full origin-left rounded-full bg-ink"
                  initial={{ transform: 'scaleX(0)' }}
                  animate={{ transform: `scaleX(${max ? r.value / max : 0})` }}
                  transition={{ duration: 0.45, ease, delay: i * 0.03 }}
                />
              </div>
            </div>
            <span className={cn('text-right text-xs font-medium tabular', r.unpriced && 'text-ink-3')}>{r.unpriced ? 'No price' : money(r.value, !!r.estimate)}</span>
          </li>
            </TooltipTrigger>
            <TooltipContent side="top">{r.detail}</TooltipContent>
          </Tooltip>
        ))}
      </ul>
    </section>
  )
}

export function Analytics({ onOpenSession }: { onOpenSession: (id: string) => void }) {
  const [range, setRange] = useState<Range>(() => (localStorage.getItem('razh:usage-range') as Range | null) ?? '30')
  const [asTable, setAsTable] = useState(false)
  const [source, setSource] = useState<Source>(() => (localStorage.getItem('razh:usage-source') as Source | null) ?? 'all')
  const report = useQuery({
    queryKey: ['usage', range, source],
    queryFn: () => api<Report>(`/api/usage?days=${range}${source === 'all' ? '' : `&provider=${source}`}`),
    placeholderData: (prev) => prev,
    refetchInterval: 30_000,
  })
  const sessions = useQuery({ queryKey: ['sessions'], queryFn: () => api<SessionRow[]>('/api/sessions') })
  const titles = useMemo(() => new Map((sessions.data ?? []).map((s) => [s.sessionId, s.summary])), [sessions.data])

  const r = report.data
  const t = r?.totals
  const cacheShare = t && tokensOf(t) ? Math.round((t.cacheRead / tokensOf(t)) * 100) : 0
  const dailyTotals = useMemo(() => {
    const m = new Map<string, number>()
    for (const d of r?.daily ?? []) m.set(d.day, (m.get(d.day) ?? 0) + d.cost)
    return [...m.entries()].reverse()
  }, [r?.daily])

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto flex max-w-5xl flex-col gap-8 px-8 pt-10 pb-12">
        <header className="flex flex-wrap items-end justify-between gap-4">
          <div className="space-y-1">
            <h1 className="text-lg font-semibold">Usage</h1>
            <p className="max-w-[65ch] text-xs text-ink-3">
              Every Claude Code session on this Mac, priced at API list rates. A subscription bills differently, so read
              these as what the work would cost on the API.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
          <Segmented
            label="Source"
            value={source}
            options={SOURCES}
            onChange={(v) => {
              setSource(v)
              localStorage.setItem('razh:usage-source', v)
            }}
          />
          <Segmented
            label="Range"
            value={range}
            options={RANGES}
            onChange={(v) => {
              setRange(v)
              localStorage.setItem('razh:usage-range', v)
            }}
          />
          </div>
        </header>

        {report.isError && <p className="text-xs text-error">Could not load usage. {report.error.message}</p>}

        <AnimatePresence mode="wait" initial={false}>
          <motion.p
            key={`${range}-${t?.cost ?? 'x'}`}
            initial={{ opacity: 0, filter: 'blur(3px)' }}
            animate={{ opacity: 1, filter: 'blur(0px)' }}
            exit={{ opacity: 0, transition: { duration: 0.08 } }}
            transition={{ duration: 0.25, ease }}
            className="max-w-[70ch] text-base leading-relaxed text-ink-2"
          >
            {t ? (
              <>
                <span className="text-xl font-semibold text-ink tabular">{money(t.cost, source === 'codex')}</span> across{' '}
                <span className="font-medium text-ink tabular">{t.sessions}</span> sessions and{' '}
                <span className="font-medium text-ink tabular">{compact(t.responses)}</span> responses.{' '}
                <span className="font-medium text-ink tabular">{compact(tokensOf(t))}</span> tokens, {cacheShare}% of them read from cache.
                {source !== 'claude' && (
                  <span className="text-ink-3"> Codex amounts are estimates at OpenAI API list prices{source === 'all' ? ' and are included in the total' : ''}.</span>
                )}
                {t.unpriced > 0 && <span className="text-ink-3"> {t.unpriced} responses used a model with no known price.</span>}
              </>
            ) : (
              <span className="inline-block h-6 w-96 animate-pulse rounded-md bg-paper-2" />
            )}
          </motion.p>
        </AnimatePresence>

        <section>
          <div className="flex items-center justify-between pb-2">
            <h2 className="text-2xs font-medium tracking-wide text-ink-3 uppercase">Daily spend</h2>
            <button
              type="button"
              onClick={() => setAsTable((v) => !v)}
              aria-pressed={asTable}
              className="pressable rounded-md px-2 py-1 text-2xs font-medium text-ink-3 hover:bg-paper-2 hover:text-ink"
            >
              {asTable ? 'Show chart' : 'Show table'}
            </button>
          </div>
          {r &&
            (asTable ? (
              <div className="max-h-64 overflow-y-auto rounded-lg border border-hairline">
                <table className="w-full text-xs">
                  <thead className="sticky top-0 bg-paper text-left text-2xs text-ink-3">
                    <tr>
                      <th className="px-3 py-1.5 font-medium">Day</th>
                      <th className="px-3 py-1.5 text-right font-medium">Spend</th>
                    </tr>
                  </thead>
                  <tbody>
                    {dailyTotals.map(([day, cost]) => (
                      <tr key={day} className="border-t border-hairline">
                        <td className="px-3 py-1.5">{day}</td>
                        <td className="px-3 py-1.5 text-right tabular">{usd(cost)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <DailyChart key={range} rows={r.daily} from={r.from} />
            ))}
        </section>

        <div className="grid gap-8 md:grid-cols-2">
          <BarList
            title="By model"
            ready={!!r}
            rows={(r?.byModel ?? []).map((m) => ({
              key: m.model,
              label: modelName(m.model),
              value: m.cost,
              estimate: m.provider === 'codex',
              unpriced: m.unpriced === m.responses,
              detail: `${compact(m.output)} output · ${compact(m.cacheRead)} cache read · ${compact(m.responses)} responses`,
            }))}
          />
          <BarList
            title="By project"
            ready={!!r}
            rows={(r?.byProject ?? []).map((p) => ({
              key: p.cwd ?? 'unknown',
              label: projectName(p.cwd ?? undefined),
              sub: shortPath(p.cwd ?? undefined),
              value: p.cost,
              estimate: source === 'codex',
              detail: `${p.sessions} sessions · ${compact(p.output)} output tokens`,
            }))}
          />
        </div>

        <section>
          <h2 className="pb-2 text-2xs font-medium tracking-wide text-ink-3 uppercase">Most expensive sessions</h2>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="text-left text-2xs text-ink-3">
                <tr>
                  <th className="py-1.5 pr-3 font-medium">Session</th>
                  <th className="px-3 py-1.5 font-medium">Project</th>
                  <th className="px-3 py-1.5 text-right font-medium">Output</th>
                  <th className="px-3 py-1.5 text-right font-medium">Responses</th>
                  <th className="px-3 py-1.5 text-right font-medium">Last active</th>
                  <th className="py-1.5 pl-3 text-right font-medium">Spend</th>
                </tr>
              </thead>
              <tbody>
                {(r?.topSessions ?? []).map((s, i) => (
                  <motion.tr
                    key={s.sessionId}
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    transition={{ duration: 0.2, delay: Math.min(i, 12) * 0.02 }}
                    onClick={() => onOpenSession(s.sessionId)}
                    onKeyDown={(e) => e.key === 'Enter' && onOpenSession(s.sessionId)}
                    tabIndex={0}
                    className={cn('cursor-pointer border-t border-hairline outline-none hover:bg-paper-2 focus-visible:bg-paper-2')}
                  >
                    <td className="max-w-72 truncate py-2 pr-3 font-medium">
                      <span className="flex items-center gap-1.5">
                        <ProviderIcon provider={s.provider} className="size-3 shrink-0" />
                        <span className="truncate">{titles.get(s.sessionId) ?? s.sessionId.slice(0, 8)}</span>
                      </span>
                    </td>
                    <td className="max-w-48 truncate px-3 py-2 text-ink-3">{projectName(s.cwd ?? undefined)}</td>
                    <td className="px-3 py-2 text-right text-ink-2 tabular">{compact(s.output)}</td>
                    <td className="px-3 py-2 text-right text-ink-2 tabular">{s.responses}</td>
                    <td className="px-3 py-2 text-right text-ink-3">{timeAgo(s.last)}</td>
                    <td className="py-2 pl-3 text-right font-medium tabular">{money(s.cost, s.provider === 'codex')}</td>
                  </motion.tr>
                ))}
              </tbody>
            </table>
            {r && r.topSessions.length === 0 && <EmptyState icon={IconChart} hue={225} title="No sessions in this range" />}
          </div>
        </section>
      </div>
    </div>
  )
}
