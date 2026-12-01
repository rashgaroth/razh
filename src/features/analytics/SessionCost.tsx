import { useQuery } from '@tanstack/react-query'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { api } from '@/lib/api'
import { compact, modelName, usd } from '@/lib/format'
import type { Provider } from '@/lib/types'

type Totals = { input: number; output: number; cacheWrite: number; cacheRead: number; cost: number; responses: number }
type Breakdown = { totals: Totals; byModel: (Totals & { model: string })[] }

/** Session spend in the chat header; click for the per-model and per-token-type split. */
export function SessionCost({ sessionId, provider, turnKey }: { sessionId: string; provider: Provider; turnKey?: number }) {
  // Codex prices are estimates of OpenAI API list prices; Claude's are list prices.
  const approx = provider === 'codex' ? '≈ ' : ''
  const q = useQuery({
    // turnKey changes after every finished turn, which refreshes the total.
    queryKey: ['usage-session', sessionId, turnKey],
    queryFn: () => api<Breakdown>(`/api/usage/sessions/${sessionId}`),
    placeholderData: (prev) => prev,
  })
  const t = q.data?.totals
  if (!t || t.responses === 0) return null

  const rows: [string, number][] = [
    ['Input', t.input],
    ['Output', t.output],
    ['Cache write', t.cacheWrite],
    ['Cache read', t.cacheRead],
  ]

  return (
    <Popover>
      <PopoverTrigger asChild>
        <button type="button" className="pressable h-6 rounded-full px-2 text-2xs font-medium text-ink-2 tabular transition-colors duration-150 hover:bg-paper-3 hover:text-ink">
          {approx}
          {usd(t.cost)}
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="squircle w-64 rounded-lg border-hairline bg-paper p-3 text-2xs shadow-none">
        <p className="text-ink-3">{approx ? 'Estimated spend at OpenAI API list prices' : 'Session spend at API list prices'}</p>
        <p className="pb-2 text-base font-semibold tabular">
          {approx}
          {usd(t.cost)}
        </p>
        {q.data!.byModel.map((m) => (
          <p key={m.model} className="flex justify-between tabular">
            <span>{modelName(m.model)}</span>
            <span>{usd(m.cost)}</span>
          </p>
        ))}
        <div className="mt-2 space-y-0.5 border-t border-hairline pt-2 text-ink-2">
          {rows.map(([label, n]) => (
            <p key={label} className="flex justify-between tabular">
              <span>{label}</span>
              <span>{compact(n)} tokens</span>
            </p>
          ))}
          <p className="flex justify-between tabular">
            <span>Responses</span>
            <span>{t.responses}</span>
          </p>
        </div>
      </PopoverContent>
    </Popover>
  )
}
