import { useQuery } from '@tanstack/react-query'
import { api } from '@/lib/api'
import { parseModel } from './prefs'

export type ModelInfo = {
  value: string
  /** Claude: the full id an alias stands for, as transcripts record it. */
  resolvedModel?: string
  displayName: string
  description: string
  supportedEffortLevels?: string[]
  /** Codex reports its per-model default; Claude picks its own. */
  defaultEffort?: string
}

export function useModels() {
  const claude = useQuery({ queryKey: ['models'], queryFn: () => api<ModelInfo[]>('/api/models'), staleTime: Infinity })
  const codex = useQuery({ queryKey: ['codex-models'], queryFn: () => api<ModelInfo[]>('/api/codex/models'), staleTime: Infinity, retry: false })
  return { claude, codex }
}

/** The picked model's catalog entry. A Codex "default" pick resolves to the model Codex marks as default (listed first). */
export function useModelInfo(value: string) {
  const { claude, codex } = useModels()
  const selected = parseModel(value)
  if (selected.provider === 'codex') return selected.model ? codex.data?.find((m) => m.value === selected.model) : codex.data?.[0]
  return claude.data?.find((m) => m.value === (selected.model ?? 'default'))
}
