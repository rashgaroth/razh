import { useMemo } from 'react'
import { encode } from 'uqr'
import { cn } from '@/lib/utils'

/**
 * A QR code drawn as SVG: rounded modules and finder rings in fixed ink on a
 * fixed light tile, in both themes, since phone cameras read dark-on-light best.
 * Used for Remote Control links and WhatsApp pairing.
 */
export function QrCode({ value, label, className }: { value: string; label: string; className?: string }) {
  const qr = useMemo(() => encode(value, { ecc: 'M', border: 0 }), [value])
  const n = qr.size
  const finders: [number, number][] = [
    [0, 0],
    [n - 7, 0],
    [0, n - 7],
  ]
  const inFinder = (x: number, y: number) => finders.some(([fx, fy]) => x >= fx && x < fx + 7 && y >= fy && y < fy + 7)

  return (
    <div className={cn('squircle rounded-md bg-[oklch(0.985_0.004_70)] p-3 ring-1 ring-hairline', className)}>
      <svg viewBox={`0 0 ${n} ${n}`} role="img" aria-label={label} className="block aspect-square w-full text-[oklch(0.2_0.006_70)]">
        <g fill="currentColor">
          {qr.data.flatMap((row, y) =>
            row.map((dark, x) => (dark && !inFinder(x, y) ? <rect key={`${x}-${y}`} x={x + 0.06} y={y + 0.06} width={0.88} height={0.88} rx={0.3} /> : null)),
          )}
          {finders.map(([x, y]) => (
            <g key={`${x}-${y}`}>
              <rect x={x + 0.5} y={y + 0.5} width={6} height={6} rx={1.8} fill="none" stroke="currentColor" strokeWidth={1} />
              <rect x={x + 2} y={y + 2} width={3} height={3} rx={0.9} />
            </g>
          ))}
        </g>
      </svg>
    </div>
  )
}
