import { useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { formatTime } from './shared'
import { BARS } from './usePeaks'

const STEP = 5

/**
 * Pointer and keyboard seeking shared by the video scrubber and the audio
 * waveform: press anywhere to jump, drag with pointer capture, arrow keys
 * move 5 s, and a hover time follows the pointer.
 */
function useSeek(duration: number, current: number, onSeek: (t: number) => void) {
  const ref = useRef<HTMLDivElement>(null)
  const [dragging, setDragging] = useState(false)
  const [hover, setHover] = useState<number>()
  const at = (e: PointerEvent) => {
    const box = ref.current!.getBoundingClientRect()
    return Math.min(1, Math.max(0, (e.clientX - box.left) / box.width)) * duration
  }
  const handlers = {
    onPointerDown(e: PointerEvent) {
      if (!duration || e.button !== 0) return
      e.currentTarget.setPointerCapture(e.pointerId)
      setDragging(true)
      onSeek(at(e))
    },
    onPointerMove(e: PointerEvent) {
      if (!duration) return
      const t = at(e)
      setHover(t)
      if (dragging) onSeek(t)
    },
    onPointerUp(e: PointerEvent) {
      e.currentTarget.releasePointerCapture(e.pointerId)
      setDragging(false)
    },
    onPointerLeave() {
      if (!dragging) setHover(undefined)
    },
    onKeyDown(e: KeyboardEvent) {
      const to = { ArrowLeft: current - STEP, ArrowRight: current + STEP, Home: 0, End: duration }[e.key]
      if (to === undefined || !duration) return
      e.preventDefault()
      e.stopPropagation()
      onSeek(Math.min(duration, Math.max(0, to)))
    },
  }
  const a11y = {
    role: 'slider',
    tabIndex: 0,
    'aria-valuemin': 0,
    'aria-valuemax': Math.round(duration),
    'aria-valuenow': Math.round(current),
    'aria-valuetext': `${formatTime(current)} of ${formatTime(duration)}`,
  } as const
  return { ref, dragging, hover, handlers, a11y }
}

function HoverTime({ time, duration, below = false, className }: { time?: number; duration: number; below?: boolean; className?: string }) {
  if (time === undefined || !duration) return null
  return (
    <span
      aria-hidden
      className={cn(
        'pointer-events-none absolute z-10 -translate-x-1/2 rounded-sm px-1.5 py-0.5 text-2xs tabular',
        below ? 'top-full mt-1' : 'bottom-full mb-1.5',
        className,
      )}
      style={{ left: `${(time / duration) * 100}%` }}
    >
      {formatTime(time)}
    </span>
  )
}

/** A thin seek bar for video: played and buffered fills, a thumb that grows while hovered or dragged. */
export function Scrubber({
  duration,
  current,
  buffered,
  onSeek,
  label,
}: {
  duration: number
  current: number
  buffered: number
  onSeek: (t: number) => void
  label: string
}) {
  const { ref, dragging, hover, handlers, a11y } = useSeek(duration, current, onSeek)
  const played = duration ? current / duration : 0
  return (
    <div
      ref={ref}
      {...a11y}
      {...handlers}
      aria-label={label}
      className="group/scrub relative flex h-5 flex-1 cursor-pointer touch-none items-center outline-none"
    >
      <HoverTime time={hover} duration={duration} className="bg-term-fg text-term" />
      <div className="relative h-1 w-full overflow-hidden rounded-full bg-term-fg/20 transition-transform duration-150 ease-out group-hover/scrub:scale-y-150">
        <div className="absolute inset-0 origin-left bg-term-fg/25" style={{ transform: `scaleX(${duration ? buffered / duration : 0})` }} />
        <div className="absolute inset-0 origin-left bg-term-fg" style={{ transform: `scaleX(${played})` }} />
      </div>
      <div
        aria-hidden
        className={cn(
          'absolute size-3 -translate-x-1/2 rounded-full bg-term-fg transition-transform duration-150 ease-out',
          dragging ? 'scale-100' : 'scale-0 group-hover/scrub:scale-100 group-focus-visible/scrub:scale-100',
        )}
        style={{ left: `${played * 100}%` }}
      />
    </div>
  )
}


/**
 * The song as bars: the played part in ink, the rest faint. The ink copy is
 * clipped instead of recolouring bars, so progress costs one style write.
 */
export function Waveform({
  peaks,
  duration,
  current,
  onSeek,
  label,
}: {
  peaks?: number[]
  duration: number
  current: number
  onSeek: (t: number) => void
  label: string
}) {
  const { ref, hover, handlers, a11y } = useSeek(duration, current, onSeek)
  const played = duration ? (current / duration) * 100 : 0
  const bars = (className: string): ReactNode => (
    <div className={cn('absolute inset-0 flex items-center gap-[2px]', className)}>
      {Array.from({ length: BARS }, (_, i) => (
        <span key={i} className="flex-1 rounded-full bg-current" style={{ height: `${Math.max(10, (peaks?.[i] ?? 0.3) * 100)}%` }} />
      ))}
    </div>
  )
  return (
    <div ref={ref} {...a11y} {...handlers} aria-label={label} className="group/wave relative h-8 w-full cursor-pointer touch-none outline-none">
      {/* Below the bars: above them sits the name and time line. */}
      <HoverTime time={hover} duration={duration} below className="bg-ink text-paper" />
      {bars('text-ink-3/35')}
      <div aria-hidden className="absolute inset-0 text-ink" style={{ clipPath: `inset(0 ${100 - played}% 0 0)` }}>
        {bars('')}
      </div>
      {hover !== undefined && duration > 0 && (
        <div aria-hidden className="absolute inset-y-0 w-px bg-ink/40" style={{ left: `${(hover / duration) * 100}%` }} />
      )}
    </div>
  )
}
