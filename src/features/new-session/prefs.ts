import type { NewSessionOptions } from '@/features/sessions/useLiveSession'
import type { Provider } from '@/lib/types'

export type Mode = NewSessionOptions['permissionMode']

export const MODES: { value: Mode; label: string; hint: string; danger?: boolean }[] = [
  { value: 'default', label: 'Ask', hint: 'Asks before edits and commands' },
  { value: 'acceptEdits', label: 'Auto-edit', hint: 'Edits files freely, asks before commands' },
  { value: 'plan', label: 'Plan', hint: 'Reads and plans, changes nothing' },
  { value: 'bypassPermissions', label: 'Bypass', hint: 'Runs everything without asking', danger: true },
]

/** What each mode means for Codex, where it maps onto an approval policy plus a sandbox. */
const CODEX_HINTS: Record<Mode, string> = {
  default: 'Sandboxed to this folder, asks before anything it does not trust',
  acceptEdits: 'Sandboxed to this folder, asks only to step outside it',
  plan: 'Plan mode in a read-only sandbox; may ask you questions',
  bypassPermissions: 'No sandbox, never asks',
}

export function modeHint(mode: Mode, provider: Provider) {
  return provider === 'codex' ? CODEX_HINTS[mode] : MODES.find((m) => m.value === mode)?.hint
}

const KEY = 'razh:new-session'

export type NewSessionPrefs = { model: string; mode: Mode; effort: string }

export function loadPrefs(): NewSessionPrefs {
  try {
    const p = JSON.parse(localStorage.getItem(KEY) ?? '{}')
    return {
      model: typeof p.model === 'string' ? p.model : 'default',
      mode: MODES.some((m) => m.value === p.mode) ? p.mode : 'default',
      effort: typeof p.effort === 'string' ? p.effort : '',
    }
  } catch {
    return { model: 'default', mode: 'default', effort: '' }
  }
}

export function savePrefs(prefs: NewSessionPrefs) {
  localStorage.setItem(KEY, JSON.stringify(prefs))
}

/**
 * Picker values carry their provider: `claude:opus`, `codex:gpt-6-astra`.
 * A bare value (saved before Codex existed) means Claude.
 */
export function parseModel(value: string): { provider: Provider; model?: string } {
  const [head, ...rest] = value.split(':')
  if (head === 'codex' || head === 'claude') {
    const model = rest.join(':')
    return { provider: head, model: model && model !== 'default' ? model : undefined }
  }
  return { provider: 'claude', model: value && value !== 'default' ? value : undefined }
}
