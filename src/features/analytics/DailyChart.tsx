import { motion, useReducedMotion } from 'motion/react'
import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'

/** One day's value; several rows for one day add up (spend comes per model). */
export type DayValue = { day: string; value: number }

type Day = { day: string; value: number }

const H = 180
const PAD = { top: 8, right: 0, bottom: 22, left: 44 }
const ease = [0.23, 1, 0.32, 1] as const

/** Every calendar day in the range, so quiet days show as gaps instead of disappearing. */
function fillDays(rows: DayValue[], from: number): Day[] {
  const byDay = new Map<string, number>()
  for (const r of rows) byDay.set(r.day, (byDay.get(r.day) ?? 0) + r.value)
  const first = from || (rows[0] ? new Date(`${rows[0].day}T00:00:00`).getTime() : Date.now())
  const out: Day[] = []
  const cursor = new Date(first)
  cursor.setHours(0, 0, 0, 0)
  const today = new Date()
  while (cursor <= today) {
    const key = `${cursor.getFullYear()}-${String(cursor.getMonth() + 1).padStart(2, '0')}-${String(cursor.getDate()).padStart(2, '0')}`
    out.push({ day: key, value: byDay.get(key) ?? 0 })
    cursor.setDate(cursor.getDate() + 1)
  }
  return out
}

/** Round axis maximum: 1, 2 or 5 times a power of ten. */
function niceMax(v: number) {
  if (v <= 0) return 1
  const p = 10 ** Math.floor(Math.log10(v))
  return [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].map((m) => m * p).find((m) => m >= v)!
}

const dayLabel = (day: string, opts: Intl.DateTimeFormatOptions) =>
  new Date(`${day}T00:00:00`).toLocaleDateString('en-US', opts)

/**
 * One value per calendar day as a single ink series. `format` writes axis
 * ticks and the accessible label; hovering a column shows `tip` for that day.
 */
export function DailyChart({
  rows,
  from,
  label,
  format,
  tip,
}: {
  rows: DayValue[]
  from: number
  label: string
  format: (v: number) => string
  tip: (day: string, value: number) => ReactNode
}) {
  const ref = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  const [hover, setHover] = useState<number | null>(null)
  const reduce = useReducedMotion()

  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => setWidth(e.contentRect.width))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const days = useMemo(() => fillDays(rows, from), [rows, from])
  const max = niceMax(Math.max(0, ...days.map((d) => d.value)))
  const plotW = Math.max(0, width - PAD.left - PAD.right)
  const plotH = H - PAD.top - PAD.bottom
  const slot = days.length ? plotW / days.length : 0
  const gap = Math.min(2, slot * 0.25)
  // Wide ranges get thin bars; short ranges cap the width so bars stay marks, not slabs.
  const barW = Math.max(1, Math.min(slot - gap, 28))
  const y = (v: number) => PAD.top + plotH - (v / max) * plotH
  const ticks = [0, max / 2, max]
  const labelEvery = Math.max(1, Math.ceil(days.length / Math.max(1, Math.floor(plotW / 64))))
  const active = hover !== null ? days[hover] : null

  return (
    <div ref={ref} className="relative" onMouseLeave={() => setHover(null)}>
      {width > 0 && (
        <svg width={width} height={H} role="img" aria-label={`${label}, ${days.length} days, peak ${format(Math.max(0, ...days.map((d) => d.value)))}`}>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={PAD.left} x2={width - PAD.right} y1={y(t)} y2={y(t)} className="stroke-hairline" strokeWidth={1} />
              <text x={PAD.left - 8} y={y(t)} dy="0.32em" textAnchor="end" className="fill-ink-3 text-2xs tabular">
                {format(t)}
              </text>
            </g>
          ))}

          {days.map((d, i) => {
            const h = Math.max(d.value > 0 ? 2 : 0, (d.value / max) * plotH)
            const x = PAD.left + i * slot + (slot - barW) / 2
            const r = Math.min(4, barW / 2, h)
            const dim = hover !== null && hover !== i
            return (
              <g key={d.day}>
                {h > 0 && (
                  <motion.path
                    d={`M${x},${PAD.top + plotH} v${-(h - r)} q0,${-r} ${r},${-r} h${barW - 2 * r} q${r},0 ${r},${r} v${h - r} z`}
                    className="fill-ink"
                    initial={reduce ? false : { opacity: 0, transform: 'scaleY(0.6)' }}
                    animate={{ opacity: dim ? 0.35 : 1, transform: 'scaleY(1)' }}
                    transition={{ duration: 0.35, ease, delay: reduce ? 0 : Math.min(i, 40) * 0.008 }}
                    style={{ transformOrigin: `0 ${PAD.top + plotH}px`, transformBox: 'view-box' }}
                  />
                )}
                {/* Hit target spans the whole column, larger than the bar. */}
                <rect
                  x={PAD.left + i * slot}
                  y={PAD.top}
                  width={slot}
                  height={plotH}
                  fill="transparent"
                  onMouseEnter={() => setHover(i)}
                />
                {i % labelEvery === 0 && (
                  <text x={x + barW / 2} y={H - 6} textAnchor="middle" className="fill-ink-3 text-2xs">
                    {dayLabel(d.day, { month: 'short', day: 'numeric' })}
                  </text>
                )}
              </g>
            )
          })}
        </svg>
      )}

      {active && hover !== null && (
        <div
          className="squircle pointer-events-none absolute z-10 min-w-40 rounded-lg border border-hairline bg-paper px-3 py-2 text-2xs"
          style={{
            left: Math.min(Math.max(PAD.left + hover * slot + slot / 2 - 80, 0), width - 170),
            top: 0,
          }}
        >
          <p className="font-medium text-ink">{dayLabel(active.day, { weekday: 'short', month: 'short', day: 'numeric' })}</p>
          {tip(active.day, active.value)}
        </div>
      )}
    </div>
  )
}
