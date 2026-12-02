import { Segmented } from '@/components/Segmented'
import type { Provider } from '@/lib/types'
import { MODES, modeHint, type Mode } from './prefs'

export function ModeSwitch({ value, onChange, provider = 'claude' }: { value: Mode; onChange: (m: Mode) => void; provider?: Provider }) {
  return (
    <div className="space-y-1.5">
      <Segmented label="Permission mode" value={value} options={MODES} onChange={onChange} />
      <p className="text-2xs text-ink-3">{modeHint(value, provider)}</p>
    </div>
  )
}
