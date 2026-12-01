/**
 * Shared reading of "how full" for the context window and plan usage rings:
 * blue while there is room, amber as it fills, red when it is time to clear,
 * compact or wait for the reset.
 */
export type Tone = 'ok' | 'mid' | 'high'

export const MID_AT = 50
export const HIGH_AT = 80

export function tone(percent: number): Tone {
  return percent >= HIGH_AT ? 'high' : percent >= MID_AT ? 'mid' : 'ok'
}

export const TONE_STROKE: Record<Tone, string> = { ok: 'stroke-meter-ok', mid: 'stroke-waiting', high: 'stroke-error' }
export const TONE_TEXT: Record<Tone, string> = { ok: 'text-meter-ok', mid: 'text-waiting', high: 'text-error' }

/** `2h 05m`, `4d 10h`, `12m`: how long until a moment, for reset times. */
export function until(ms: number, now = Date.now()) {
  const mins = Math.max(0, Math.round((ms - now) / 60_000))
  if (mins < 60) return `${mins}m`
  const hours = Math.floor(mins / 60)
  if (hours < 24) return `${hours}h ${String(mins % 60).padStart(2, '0')}m`
  return `${Math.floor(hours / 24)}d ${hours % 24}h`
}

const timeFmt = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' })
const dayFmt = new Intl.DateTimeFormat(undefined, { weekday: 'short', hour: '2-digit', minute: '2-digit' })

/** The reset moment in local time: just the time today, with the weekday otherwise. */
export function resetAt(ms: number, now = Date.now()) {
  return new Date(ms).toDateString() === new Date(now).toDateString() ? timeFmt.format(ms) : dayFmt.format(ms)
}
