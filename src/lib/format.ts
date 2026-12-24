const rtf = new Intl.RelativeTimeFormat('en', { numeric: 'auto', style: 'narrow' })

const STEPS: [Intl.RelativeTimeFormatUnit, number][] = [
  ['second', 60],
  ['minute', 60],
  ['hour', 24],
  ['day', 7],
  ['week', 4.35],
  ['month', 12],
  ['year', Infinity],
]

export function timeAgo(ms: number, now = Date.now()) {
  let value = (ms - now) / 1000
  for (const [unit, size] of STEPS) {
    if (Math.abs(value) < size) return rtf.format(Math.round(value), unit)
    value /= size
  }
  return ''
}

/** Last path segment, with the home directory shortened to `~`. */
export function projectName(cwd?: string) {
  if (!cwd) return 'Unknown'
  return cwd.split('/').filter(Boolean).pop() ?? cwd
}

export function shortPath(cwd?: string) {
  return cwd?.replace(/^\/Users\/[^/]+/, '~') ?? ''
}

const usdFmt = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 2 })
const usdSmall = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 3, maximumFractionDigits: 3 })
const compactFmt = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 })

/** A span of seconds as hours and minutes: `6h 40m`, `25m`, `0m`. */
export function hours(seconds: number) {
  const m = Math.floor(seconds / 60)
  const h = Math.floor(m / 60)
  return h ? `${h}h ${m % 60}m` : `${m}m`
}

/** Dollars with cents; sub-dollar amounts keep a third digit so small turns stay readable. */
export function usd(n: number) {
  return n > 0 && n < 1 ? usdSmall.format(n) : usdFmt.format(n)
}

export function compact(n: number) {
  return compactFmt.format(n)
}

/** `claude-opus-5-5` → `Opus 5.5`, `claude-haiku-4-5-20251001` → `Haiku 4.5`. */
export function modelName(id: string) {
  const gpt = id.match(/^gpt-([\d.]+)(?:-(.+))?$/)
  if (gpt) return `GPT-${gpt[1]}${gpt[2] ? ` ${gpt[2][0].toUpperCase()}${gpt[2].slice(1)}` : ''}`
  const m = id.replace(/^claude-/, '').replace(/-\d{8}$/, '').match(/^([a-z]+)-(\d+)(?:-(\d+))?$/)
  if (!m) return id
  return `${m[1][0].toUpperCase()}${m[1].slice(1)} ${m[2]}${m[3] ? `.${m[3]}` : ''}`
}

/** Displays absolute paths under home as `~/...`. */
export function tilde(path: string, home?: string) {
  return home && (path === home || path.startsWith(`${home}/`)) ? `~${path.slice(home.length)}` : path
}
