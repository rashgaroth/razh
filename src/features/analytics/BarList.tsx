import { motion } from 'motion/react'
import IconChart from '~icons/solar/chart-2-bold-duotone'
import { EmptyState } from '@/components/EmptyState'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { cn } from '@/lib/utils'

/** One bar: `value` sets its length, `shown` is the figure printed at its end (muted when `muted`). */
export type BarRow = { key: string; label: string; sub?: string; value: number; shown: string; muted?: boolean; detail: string }

const ease = [0.23, 1, 0.32, 1] as const

/** A titled list of horizontal bars scaled to the largest row; each row's tooltip carries its detail. */
export function BarList({ title, rows, ready, empty }: { title: string; rows: BarRow[]; ready: boolean; empty: string }) {
  const max = Math.max(0, ...rows.map((r) => r.value))
  return (
    <section>
      <h2 className="pb-2 text-2xs font-medium tracking-wide text-ink-3 uppercase">{title}</h2>
      {ready && rows.length === 0 && <EmptyState icon={IconChart} hue={225} title={empty} />}
      <ul className="space-y-1">
        {rows.map((r, i) => (
          <Tooltip key={r.key}>
            <TooltipTrigger asChild>
              <li
                tabIndex={0}
                className="group relative grid grid-cols-[1fr_5.5rem] items-center gap-x-3 rounded-md px-2 py-1.5 outline-none hover:bg-paper-2 focus-visible:bg-paper-2"
              >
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
                <span className={cn('text-right text-xs font-medium tabular', r.muted && 'text-ink-3')}>{r.shown}</span>
              </li>
            </TooltipTrigger>
            <TooltipContent side="top">{r.detail}</TooltipContent>
          </Tooltip>
        ))}
      </ul>
    </section>
  )
}
