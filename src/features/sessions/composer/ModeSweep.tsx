import { useLayoutEffect, useRef, useState } from 'react'

/** Matches the composer's `rounded-lg`. */
const RADIUS = 14
const DURATION = 720
const EASE = 'cubic-bezier(0.77, 0, 0.175, 1)'

/** A rounded rect traced clockwise from the middle of its left edge, inset so a 1.5px stroke stays inside. */
function outline(w: number, h: number) {
  const i = 0.75
  const r = Math.min(RADIUS, h / 2 - i, w / 2 - i)
  const [x0, y0, x1, y1] = [i, i, w - i, h - i]
  return [
    `M ${x0} ${h / 2}`,
    `V ${y0 + r} A ${r} ${r} 0 0 1 ${x0 + r} ${y0}`,
    `H ${x1 - r} A ${r} ${r} 0 0 1 ${x1} ${y0 + r}`,
    `V ${y1 - r} A ${r} ${r} 0 0 1 ${x1 - r} ${y1}`,
    `H ${x0 + r} A ${r} ${r} 0 0 1 ${x0} ${y1 - r} Z`,
  ].join(' ')
}

/**
 * Plays once when the permission mode changes: two comets of the new mode's
 * color leave the mode button on the left, run the composer's edge in
 * opposite directions and meet by Send, then fade. Mount it with a new `key`
 * per change. Skipped under reduced motion. `onRing`: the composer already
 * wears a ring of this color (Plan, Bypass), so the head leans toward ink.
 */
export function ModeSweep({ color, onRing }: { color: string; onRing?: boolean }) {
  const svg = useRef<SVGSVGElement>(null)
  const [size, setSize] = useState<{ w: number; h: number }>()

  // Measured once: the sweep is over long before the composer could resize.
  useLayoutEffect(() => {
    const box = svg.current?.parentElement?.getBoundingClientRect()
    if (box) setSize({ w: box.width, h: box.height })
  }, [])

  useLayoutEffect(() => {
    if (!size || matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const paths = svg.current?.querySelectorAll<SVGPathElement>('path') ?? []
    const animations = [...paths].map((path) => {
      const length = path.getTotalLength()
      const half = length / 2
      // Head plus a fading tail; the blurred copy under it is the glow.
      const seg = Math.min(140, half * 0.45)
      const back = path.dataset.dir === 'ccw'
      path.style.strokeDasharray = `${seg} ${length}`
      const from = back ? seg : 0
      const to = back ? seg + half : -half
      return path.animate(
        [
          { strokeDashoffset: from, opacity: 0 },
          { opacity: 1, offset: 0.14 },
          { opacity: 1, offset: 0.72 },
          { strokeDashoffset: to, opacity: 0 },
        ],
        { duration: DURATION, easing: EASE, fill: 'forwards' },
      )
    })
    return () => animations.forEach((a) => a.cancel())
  }, [size])

  const d = size && outline(size.w, size.h)
  return (
    <svg ref={svg} aria-hidden className="pointer-events-none absolute inset-0 size-full overflow-visible" style={{ color }}>
      {d &&
        (['cw', 'ccw'] as const).map((dir) => (
          <g key={dir}>
            <g opacity={0.6}>
              <path data-dir={dir} d={d} fill="none" stroke="currentColor" strokeWidth={5} strokeLinecap="round" opacity={0} style={{ filter: 'blur(4px)' }} />
            </g>
            <path
              data-dir={dir}
              d={d}
              fill="none"
              stroke={onRing ? 'color-mix(in oklch, currentColor 60%, var(--ink))' : 'currentColor'}
              strokeWidth={1.75}
              strokeLinecap="round"
              opacity={0}
            />
          </g>
        ))}
    </svg>
  )
}
