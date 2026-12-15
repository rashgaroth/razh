import { tmpdir } from 'node:os'
import { query } from '../claude/query'
import type { createCodexRpc } from '../codex/rpc'

/**
 * Plan usage limits (the 5-hour and weekly windows) for Claude Code and Codex,
 * and the context window size of Claude models. None of this spends tokens:
 *
 * - Claude: an Agent SDK query whose prompt never arrives, asked for its
 *   `/usage` data and context size, then closed. The usage call is marked
 *   experimental by the SDK, so a failure just leaves Claude's limits empty.
 * - Codex: `account/rateLimits/read` on the shared app-server.
 */
export type Window = { percent: number; resetsAt?: number }
export type ProviderLimits = { plan?: string; fiveHour?: Window; weekly?: Window; error?: string }
export type Limits = { claude: ProviderLimits; codex: ProviderLimits; at: number }

const FRESH_MS = 90_000

/** A query that never starts a turn: a prompt stream that only ends when released. */
function idleQuery(model?: string) {
  let release!: () => void
  // Yields nothing on purpose: the CLI stays up for control requests without starting a turn.
  // oxlint-disable-next-line require-yield
  const prompt = (async function* () {
    await new Promise<void>((r) => (release = r))
  })()
  // Polled while the app is open: no MCP server or connector, which reading limits never needs.
  const q = query({
    prompt: prompt as never,
    options: { cwd: tmpdir(), strictMcpConfig: true, settings: { disableClaudeAiConnectors: true }, ...(model ? { model } : {}) },
  })
  return {
    q,
    close() {
      release()
      q.close()
    },
  }
}

const isoMs = (s: unknown) => (typeof s === 'string' && !Number.isNaN(Date.parse(s)) ? Date.parse(s) : undefined)

async function claudeLimits(): Promise<ProviderLimits> {
  const { q, close } = idleQuery()
  try {
    const usage = await q.usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET({ skipBehaviors: true })
    if (!usage.rate_limits_available || !usage.rate_limits) return { plan: usage.subscription_type ?? undefined, error: 'Plan limits do not apply to this login.' }
    const win = (w?: { utilization: number | null; resets_at: string | null } | null): Window | undefined =>
      w && w.utilization !== null ? { percent: w.utilization, resetsAt: isoMs(w.resets_at) } : undefined
    return { plan: usage.subscription_type ?? undefined, fiveHour: win(usage.rate_limits.five_hour), weekly: win(usage.rate_limits.seven_day) }
  } finally {
    close()
  }
}

type CodexWindow = { usedPercent?: number; windowDurationMins?: number; resetsAt?: number } | null | undefined

async function codexLimits(rpc: ReturnType<typeof createCodexRpc>): Promise<ProviderLimits> {
  const res = (await rpc.request('account/rateLimits/read', {})) as {
    rateLimits?: { primary?: CodexWindow; secondary?: CodexWindow; planType?: string }
  }
  const r = res.rateLimits
  const win = (w: CodexWindow): Window | undefined =>
    w && typeof w.usedPercent === 'number' ? { percent: w.usedPercent, resetsAt: w.resetsAt ? w.resetsAt * 1000 : undefined } : undefined
  // Codex names its windows primary and secondary; their length says which is which.
  const windows = [r?.primary, r?.secondary]
  const byLength = (mins: number) => windows.find((w) => w?.windowDurationMins === mins)
  return { plan: r?.planType, fiveHour: win(byLength(300) ?? r?.primary), weekly: win(byLength(10080) ?? r?.secondary) }
}

const failed = (err: unknown): ProviderLimits => ({ error: err instanceof Error ? err.message : String(err) })

export function createLimits(codexRpc: ReturnType<typeof createCodexRpc>) {
  let cached: Limits | undefined
  let inflight: Promise<Limits> | undefined

  async function read(): Promise<Limits> {
    if (cached && Date.now() - cached.at < FRESH_MS) return cached
    inflight ??= Promise.all([claudeLimits().catch(failed), codexLimits(codexRpc).catch(failed)])
      .then(([claude, codex]) => (cached = { claude, codex, at: Date.now() }))
      .finally(() => (inflight = undefined))
    return inflight
  }

  // Context sizes per Claude model, asked once each (they only change with a new model).
  const windows = new Map<string, Promise<number | undefined>>()
  function claudeWindow(model: string) {
    let hit = windows.get(model)
    if (!hit) {
      hit = (async () => {
        const { q, close } = idleQuery(model)
        try {
          return (await q.getContextUsage({ detail: 'summary' })).rawMaxTokens
        } catch {
          windows.delete(model)
          return undefined
        } finally {
          close()
        }
      })()
      windows.set(model, hit)
    }
    return hit
  }

  return { read, claudeWindow }
}
