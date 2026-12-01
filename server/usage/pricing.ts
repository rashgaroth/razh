/**
 * API list prices in USD per million tokens, from the claude-api skill
 * (cached 2026-11-03). Cache writes are 1.25x input (5-minute TTL) and 2x
 * input (1-hour TTL) unless a model states its own rate. Bump
 * PRICING_VERSION whenever a number here changes; stored costs are then
 * recomputed on the next server start.
 */
export const PRICING_VERSION = '2026-11-30.1'

type Price = { input: number; output: number; cacheRead: number; cacheWrite5m?: number; cacheWrite1h?: number }

const PRICES: Record<string, Price> = {
  'claude-fable-5-2': { input: 8, output: 40, cacheRead: 0.2, cacheWrite5m: 10, cacheWrite1h: 16 },
  'claude-fable-5-1': { input: 10, output: 50, cacheRead: 0.25 },
  'claude-fable-5': { input: 10, output: 50, cacheRead: 1 },
  'claude-opus-5-5': { input: 4, output: 20, cacheRead: 0.2 },
  'claude-opus-5': { input: 5, output: 25, cacheRead: 0.5 },
  'claude-opus-4-8': { input: 5, output: 25, cacheRead: 0.5 },
  'claude-opus-4-7': { input: 5, output: 25, cacheRead: 0.5 },
  'claude-opus-4-6': { input: 5, output: 25, cacheRead: 0.5 },
  'claude-sonnet-5-5': { input: 2, output: 10, cacheRead: 0.1 },
  'claude-sonnet-5': { input: 2, output: 10, cacheRead: 0.2 },
  'claude-sonnet-4-6': { input: 3, output: 15, cacheRead: 0.3 },
  'claude-haiku-5-5': { input: 0.1, output: 0.5, cacheRead: 0.01 },
  'claude-haiku-4-5': { input: 1, output: 5, cacheRead: 0.1 },
}

/** Haiku 5.5 bills 5x once a request's prompt exceeds 100K tokens. */
const LONG_PROMPT = { model: 'claude-haiku-5-5', threshold: 100_000, multiplier: 5 }

/** Fast mode runs at 2x list price on the models that offer it. */
const FAST_MULTIPLIER = 2

/** Strips date suffixes so `claude-haiku-4-5-20251001` prices as `claude-haiku-4-5`. */
export function priceKey(model: string) {
  return model.replace(/-\d{8}$/, '')
}

export function isPriced(model: string) {
  return priceKey(model) in PRICES
}

export type Tokens = { input: number; output: number; cacheWrite5m: number; cacheWrite1h: number; cacheRead: number }

/** Cost of one API response in USD, or null when the model has no known price. */
export function costOf(model: string, t: Tokens, speed?: string): number | null {
  const p = PRICES[priceKey(model)]
  if (!p) return null
  const prompt = t.input + t.cacheWrite5m + t.cacheWrite1h + t.cacheRead
  let m = speed === 'fast' ? FAST_MULTIPLIER : 1
  if (priceKey(model) === LONG_PROMPT.model && prompt > LONG_PROMPT.threshold) m *= LONG_PROMPT.multiplier
  const w5 = p.cacheWrite5m ?? p.input * 1.25
  const w1 = p.cacheWrite1h ?? p.input * 2
  return (
    (m * (t.input * p.input + t.output * p.output + t.cacheWrite5m * w5 + t.cacheWrite1h * w1 + t.cacheRead * p.cacheRead)) /
    1_000_000
  )
}

/** Codex token breakdown as reported by app-server and rollout files. */
export type CodexTokens = { inputTokens?: number; cachedInputTokens?: number; outputTokens?: number; reasoningOutputTokens?: number }

type OpenAiRate = { input: number; cachedInput: number; output: number }
type OpenAiPrice = OpenAiRate & { long?: OpenAiRate }

/**
 * OpenAI API standard-tier list prices in USD per million tokens, read from
 * https://developers.openai.com/api/docs/pricing on 2026-11-30. `long` applies
 * when a request has more than 272K input tokens. The page mentions GPT-5.6 Sol
 * promotional pricing until 2026-11-30 without saying which figures are the
 * promo, so Sol estimates may be low. codex-auto-review is not listed.
 */
const LONG_CONTEXT = 272_000
const OPENAI_PRICES: Record<string, OpenAiPrice> = {
  'gpt-6-astra': { input: 10, cachedInput: 1, output: 50, long: { input: 20, cachedInput: 2, output: 75 } },
  'gpt-5.6-sol': { input: 4, cachedInput: 0.4, output: 20, long: { input: 8, cachedInput: 0.8, output: 30 } },
  'gpt-5.6-terra': { input: 2, cachedInput: 0.2, output: 12, long: { input: 4, cachedInput: 0.4, output: 18 } },
  'gpt-5.6-luna': { input: 0.2, cachedInput: 0.02, output: 1.2, long: { input: 0.4, cachedInput: 0.04, output: 1.8 } },
  'gpt-5.5': { input: 5, cachedInput: 0.5, output: 30, long: { input: 10, cachedInput: 1, output: 45 } },
  'gpt-5.4': { input: 2.5, cachedInput: 0.25, output: 15, long: { input: 5, cachedInput: 0.5, output: 22.5 } },
  'gpt-5.4-mini': { input: 0.75, cachedInput: 0.075, output: 4.5 },
  'gpt-5.3-codex': { input: 1.75, cachedInput: 0.175, output: 14 },
}

/**
 * Estimated cost of one Codex response (or a sum of them) at OpenAI API list
 * prices, or null for models without a known price. `inputTokens` includes
 * cached tokens, and `outputTokens` already includes reasoning tokens.
 */
export function codexCostOf(model: string, t: CodexTokens): number | null {
  const price = OPENAI_PRICES[model]
  if (!price) return null
  const input = t.inputTokens ?? 0
  const rate = price.long && input > LONG_CONTEXT ? price.long : price
  const cached = Math.min(t.cachedInputTokens ?? 0, input)
  return ((input - cached) * rate.input + cached * rate.cachedInput + (t.outputTokens ?? 0) * rate.output) / 1_000_000
}
