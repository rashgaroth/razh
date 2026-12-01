import type { ReactNode } from 'react'
import { TONE_STROKE, tone } from '@/lib/meter'
import { cn } from '@/lib/utils'

/**
 * Concentric progress rings, outermost first, each colored by how full it is.
 * Starts at twelve o'clock and fills clockwise; a change glides to its new
 * length. Purely visual: callers give it an accessible label.
 */
export function Rings({
  values,
  size,
  stroke = 3,
  gap = 2,
  children,
  className,
}: {
  values: (number | undefined)[]
  size: number
  stroke?: number
  gap?: number
  children?: ReactNode
  className?: string
}) {
  return (
    <span className={cn('relative grid shrink-0 place-items-center', className)} style={{ width: size, height: size }} aria-hidden>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="absolute inset-0 -rotate-90">
        {values.map((v, i) => {
          const r = size / 2 - stroke / 2 - i * (stroke + gap)
          const c = 2 * Math.PI * r
          const pct = Math.min(100, Math.max(0, v ?? 0))
          return (
            <g key={i}>
              <circle cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={stroke} className="stroke-hairline" />
              {v !== undefined && (
                <circle
                  cx={size / 2}
                  cy={size / 2}
                  r={r}
                  fill="none"
                  strokeWidth={stroke}
                  strokeLinecap="round"
                  strokeDasharray={c}
                  // A sliver stays visible at 0-1% so a ring never reads as missing data.
                  strokeDashoffset={c * (1 - Math.max(pct, 1.5) / 100)}
                  className={cn(TONE_STROKE[tone(pct)], 'transition-[stroke-dashoffset,stroke] duration-500 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none')}
                />
              )}
            </g>
          )
        })}
      </svg>
      {children && <span className="relative grid place-items-center">{children}</span>}
    </span>
  )
}
