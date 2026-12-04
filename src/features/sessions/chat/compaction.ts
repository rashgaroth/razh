/**
 * How far along a compaction looks. The CLI says only when it starts and
 * ends, so progress is an estimate: an eased curve toward 95% over the time a
 * conversation this size usually takes, never claiming to finish early. The
 * real end then carries it to 100%.
 */

/** The estimate's ceiling until the CLI says it is done. */
export const CEILING = 0.95

/** Roughly how long summarizing `tokens` takes: 12 s plus 0.18 ms a token, between 15 s and 2 min. */
export function expectedMs(tokens?: number) {
  return Math.min(120_000, Math.max(15_000, 12_000 + (tokens ?? 100_000) * 0.18))
}

/** Estimated progress (0 to `CEILING`) after `elapsed` ms: fast at first, slowing as it nears the expected time. */
export function compactProgress(elapsed: number, expected: number) {
  if (elapsed <= 0) return 0
  return CEILING * (1 - Math.exp((-2.4 * elapsed) / expected))
}

/** "8s", "1m 04s". */
export function clock(ms: number) {
  const s = Math.max(0, Math.floor(ms / 1000))
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, '0')}s`
}
