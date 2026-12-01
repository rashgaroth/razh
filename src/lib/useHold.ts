import { useRef, useState, type CSSProperties } from 'react'

/** Hold to confirm: for actions that cannot be undone, a hold is quicker than a dialog. */
export const HOLD_MS = 1100

/**
 * Press-and-hold confirmation. Spread `handlers` on the control and put an
 * absolutely positioned overlay with `fill` inside it: it fills slowly while
 * held and snaps back fast on release. Enter and Space hold too.
 */
export function useHold(onConfirm: () => void, ms = HOLD_MS) {
  const [holding, setHolding] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const start = () => {
    if (holding) return
    setHolding(true)
    timer.current = setTimeout(() => {
      setHolding(false)
      onConfirm()
    }, ms)
  }
  const cancel = () => {
    clearTimeout(timer.current)
    setHolding(false)
  }
  const fill: CSSProperties = {
    clipPath: holding ? 'inset(0 0 0 0)' : 'inset(0 100% 0 0)',
    transition: holding ? `clip-path ${ms}ms linear` : 'clip-path 200ms cubic-bezier(0.23, 1, 0.32, 1)',
  }
  const handlers = {
    onPointerDown: start,
    onPointerUp: cancel,
    onPointerLeave: cancel,
    onKeyDown: (e: React.KeyboardEvent) => {
      if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) {
        e.preventDefault()
        start()
      }
    },
    onKeyUp: (e: React.KeyboardEvent) => (e.key === 'Enter' || e.key === ' ') && cancel(),
  }
  return { holding, handlers, fill }
}
