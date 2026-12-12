import type { ITheme } from '@xterm/xterm'

/** xterm's ANSI color slots, in palette order 0-15. */
const SLOTS = [
  'black',
  'red',
  'green',
  'yellow',
  'blue',
  'magenta',
  'cyan',
  'white',
  'brightBlack',
  'brightRed',
  'brightGreen',
  'brightYellow',
  'brightBlue',
  'brightMagenta',
  'brightCyan',
  'brightWhite',
] as const

const toHex = (r: number, g: number, b: number) => `#${[r, g, b].map((c) => c.toString(16).padStart(2, '0')).join('')}`

/**
 * The shell's colors from the app's terminal tokens (`--term-*` in globals.css),
 * for the current theme. xterm cannot parse oklch, so each token is painted on
 * a 1x1 canvas and read back as hex.
 */
export function xtermTheme(root = document.documentElement): ITheme {
  const style = getComputedStyle(root)
  const ctx = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!
  const hex = (token: string) => {
    ctx.clearRect(0, 0, 1, 1)
    ctx.fillStyle = style.getPropertyValue(token).trim() || '#000'
    ctx.fillRect(0, 0, 1, 1)
    const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data
    return toHex(r!, g!, b!)
  }
  const fg = hex('--term-fg')
  return {
    background: hex('--term-bg'),
    foreground: fg,
    cursor: fg,
    cursorAccent: hex('--term-bg'),
    selectionBackground: `${fg}40`,
    ...Object.fromEntries(SLOTS.map((slot, i) => [slot, hex(`--term-${i}`)])),
  }
}
