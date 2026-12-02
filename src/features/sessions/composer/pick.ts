import { useState } from 'react'
import { useModels, type ModelInfo } from '@/features/new-session/models'
import { getPending } from '@/features/new-session/pending'
import type { Provider } from '@/lib/types'

const KEY = 'razh:session-pick'
type Pick = { model?: string; effort?: string }

// ponytail: one entry per session ever picked for, never pruned; drop old ids if this grows.
function load(): Record<string, Pick> {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '{}')
    return v && typeof v === 'object' ? v : {}
  } catch {
    return {}
  }
}

function save(sessionId: string, pick: Pick) {
  localStorage.setItem(KEY, JSON.stringify({ ...load(), [sessionId]: pick }))
}

/** What a send from outside the composer (Retry) carries: the session's remembered pick. */
export function pickFor(sessionId: string): Pick {
  return load()[sessionId] ?? {}
}

/** The picker entry for a model a transcript recorded: an alias for a current model, else the full id itself. */
export function aliasFor(models: ModelInfo[] | undefined, model: string | undefined) {
  if (!model) return undefined
  const hit = models?.find((m) => m.value !== 'default' && (m.value === model || m.resolvedModel === model))
  return hit?.value ?? model
}

/**
 * The composer's model and effort, as picker values (`claude:opus`, effort
 * `''` for the default). Until the user picks, it shows what the session runs
 * on (its New session options, else the model its transcript last used) and
 * sends nothing, so an untouched session keeps its own settings. A pick is
 * remembered per session.
 */
export function useSessionPick(sessionId: string, provider: Provider, lastModel?: string) {
  const [picked, setPicked] = useState<Pick>(() => load()[sessionId] ?? {})
  const { claude, codex } = useModels()
  const pending = getPending(sessionId)
  const shownModel = picked.model ?? pending?.model ?? aliasFor(provider === 'claude' ? claude.data : codex.data, lastModel) ?? 'default'
  const shownEffort = picked.effort ?? pending?.effort ?? ''

  const set = (next: Pick) => {
    const merged = { ...picked, ...next }
    setPicked(merged)
    save(sessionId, merged)
  }
  return {
    value: `${provider}:${shownModel}`,
    effort: shownEffort,
    /** Picker values back to what the server takes. */
    setModel: (v: string) => {
      const model = v.slice(v.indexOf(':') + 1) || 'default'
      const pool = provider === 'claude' ? claude.data : codex.data
      // Codex's "default" is the model it lists first.
      const info = provider === 'codex' && model === 'default' ? pool?.[0] : pool?.find((m) => m.value === model)
      // An effort the new model does not offer falls back to its default.
      const keep = !shownEffort || info?.supportedEffortLevels?.includes(shownEffort)
      set(keep ? { model } : { model, effort: '' })
    },
    setEffort: (effort: string) => set({ effort }),
    /** What a send carries: only what was picked. */
    send: { model: picked.model, effort: picked.effort },
  }
}
