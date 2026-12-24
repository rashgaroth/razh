import { useState } from 'react'
import IconClock from '~icons/solar/clock-circle-bold'
import { EmptyState } from '@/components/EmptyState'
import { Segmented } from '@/components/Segmented'
import { compact, hours, projectName, shortPath } from '@/lib/format'
import { BarList } from './BarList'
import { DailyChart } from './DailyChart'

type Totals = { focus: number; prompts: number; words: number; razh: number; phone: number; terminal: number; desktop: number }
type Day = { day: string; focus: number; prompts: number; words: number; razh: number }

/** `GET /api/work`: the person's prompts and focus time over the picked range, project and provider. */
export type WorkReport = {
  from: number
  /** When RAZH first recorded a prompt or focus time; null before it ever has. */
  firstTracked: number | null
  totals: Totals
  daily: Day[]
  byProject: { cwd: string | null; focus: number; prompts: number; words: number }[]
  /** Every project folder, most recently started first, for the project filter. */
  projects: string[]
}

type Metric = 'focus' | 'prompts' | 'words'

const METRICS: { value: Metric; label: string }[] = [
  { value: 'focus', label: 'Focus' },
  { value: 'prompts', label: 'Prompts' },
  { value: 'words', label: 'Words' },
]

/** Focus is charted in hours so the axis lands on round hours instead of odd second counts. */
const CHART: Record<Metric, { label: string; value: (d: Day) => number; format: (v: number) => string }> = {
  focus: { label: 'Daily focus', value: (d) => d.focus / 3600, format: (v) => `${Number(v.toFixed(1))}h` },
  prompts: { label: 'Daily prompts', value: (d) => d.prompts, format: compact },
  words: { label: 'Daily words', value: (d) => d.words, format: compact },
}

const SOURCES: { key: 'phone' | 'terminal' | 'desktop'; label: string }[] = [
  { key: 'phone', label: 'from your phone' },
  { key: 'terminal', label: 'from the terminal' },
  { key: 'desktop', label: 'from the desktop app' },
]

const todayKey = () => new Date().toLocaleDateString('en-CA')

const Num = ({ children }: { children: string | number }) => <span className="font-medium text-ink tabular">{children}</span>

function DayTip({ d }: { d?: Day }) {
  if (!d || (!d.focus && !d.prompts)) return <p className="text-ink-3">Nothing tracked</p>
  return (
    <>
      <p className="tabular text-sm font-semibold text-ink">{hours(d.focus)} focused</p>
      <p className="flex justify-between gap-4 text-ink-2 tabular">
        <span>Prompts</span>
        <span>{d.prompts}</span>
      </p>
      <p className="flex justify-between gap-4 text-ink-2 tabular">
        <span>From RAZH</span>
        <span>{d.razh}</span>
      </p>
      <p className="flex justify-between gap-4 text-ink-2 tabular">
        <span>Words</span>
        <span>{compact(d.words)}</span>
      </p>
    </>
  )
}

/** The person's own work: time spent watching RAZH, prompts sent and words written, per day and per project. */
export function Work({ report, range }: { report?: WorkReport; range: string }) {
  const [metric, setMetric] = useState<Metric>(() => (localStorage.getItem('razh:work-metric') as Metric | null) ?? 'focus')
  const [asTable, setAsTable] = useState(false)
  const t = report?.totals
  const today = report?.daily.find((d) => d.day === todayKey())
  const others = t ? SOURCES.filter((s) => t[s.key] > 0) : []
  const tracking = report?.firstTracked ?? null
  const chart = CHART[metric]
  const days = new Map(report?.daily.map((d) => [d.day, d]))

  if (report && t && !t.focus && !t.prompts)
    return (
      <EmptyState icon={IconClock} hue={185} title="No work tracked in this range">
        Focus time counts while RAZH is in front of you.
      </EmptyState>
    )

  return (
    <section className="flex flex-col gap-6">
      <div className="space-y-1.5">
        <p className="max-w-[70ch] text-base leading-relaxed text-ink-2">
          {t ? (
            <>
              <span className="text-xl font-semibold text-ink tabular">{hours(t.focus)}</span> focused, <Num>{hours(today?.focus ?? 0)}</Num> of it
              today. <Num>{compact(t.prompts)}</Num> prompts and <Num>{compact(t.words)}</Num> words: <Num>{compact(t.razh)}</Num> sent from RAZH
              {others.map((s, i) => (
                <span key={s.key}>
                  {i === others.length - 1 ? ' and ' : ', '}
                  <Num>{compact(t[s.key])}</Num> {s.label}
                </span>
              ))}
              .
            </>
          ) : (
            <span className="inline-block h-6 w-96 animate-pulse rounded-md bg-paper-2" />
          )}
        </p>
        <p className="max-w-[70ch] text-2xs text-ink-3">
          Focus counts while RAZH is the window in front and you are active or a session is running. Prompts from your phone over Remote
          Control count; time spent on the phone does not.
          {tracking !== null && report && tracking > report.from && ` RAZH prompts and focus are tracked since ${new Date(tracking).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}.`}
        </p>
      </div>

      <section>
        <div className="flex items-center justify-between gap-3 pb-2">
          <h2 className="text-2xs font-medium tracking-wide text-ink-3 uppercase">Daily work</h2>
          <div className="flex items-center gap-2">
            {!asTable && (
              <Segmented
                label="Chart"
                value={metric}
                options={METRICS}
                onChange={(v) => {
                  setMetric(v)
                  localStorage.setItem('razh:work-metric', v)
                }}
              />
            )}
            <button
              type="button"
              onClick={() => setAsTable((v) => !v)}
              aria-pressed={asTable}
              className="pressable rounded-md px-2 py-1 text-2xs font-medium text-ink-3 hover:bg-paper-2 hover:text-ink"
            >
              {asTable ? 'Show chart' : 'Show table'}
            </button>
          </div>
        </div>
        {report &&
          (asTable ? (
            <div className="max-h-64 overflow-y-auto rounded-lg border border-hairline">
              <table className="w-full text-xs">
                <thead className="sticky top-0 bg-paper text-left text-2xs text-ink-3">
                  <tr>
                    <th className="px-3 py-1.5 font-medium">Day</th>
                    <th className="px-3 py-1.5 text-right font-medium">Focus</th>
                    <th className="px-3 py-1.5 text-right font-medium">Prompts</th>
                    <th className="px-3 py-1.5 text-right font-medium">From RAZH</th>
                    <th className="px-3 py-1.5 text-right font-medium">Words</th>
                  </tr>
                </thead>
                <tbody>
                  {[...report.daily].reverse().map((d) => (
                    <tr key={d.day} className="border-t border-hairline">
                      <td className="px-3 py-1.5">{d.day}</td>
                      <td className="px-3 py-1.5 text-right tabular">{hours(d.focus)}</td>
                      <td className="px-3 py-1.5 text-right tabular">{d.prompts}</td>
                      <td className="px-3 py-1.5 text-right tabular">{d.razh}</td>
                      <td className="px-3 py-1.5 text-right tabular">{compact(d.words)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <DailyChart
              key={`${range}-${metric}`}
              rows={report.daily.map((d) => ({ day: d.day, value: chart.value(d) }))}
              from={report.from}
              label={chart.label}
              format={chart.format}
              tip={(day) => <DayTip d={days.get(day)} />}
            />
          ))}
      </section>

      <BarList
        title="Focus by project"
        ready={!!report}
        empty="No focus in this range"
        rows={(report?.byProject ?? []).map((p) => ({
          key: p.cwd ?? 'none',
          label: p.cwd ? projectName(p.cwd) : 'Elsewhere in RAZH',
          sub: p.cwd ? shortPath(p.cwd) : undefined,
          value: p.focus,
          shown: hours(p.focus),
          detail: `${p.prompts} prompts · ${compact(p.words)} words`,
        }))}
      />
    </section>
  )
}
