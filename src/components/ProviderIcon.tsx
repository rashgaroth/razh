import IconClaude from '~icons/simple-icons/claude'
import IconCodex from '~icons/simple-icons/openai'
import { cn } from '@/lib/utils'
import { PROVIDER_LABEL, type Provider } from '@/lib/types'

const PROVIDER_ICON = { claude: IconClaude, codex: IconCodex } as const
const PROVIDER_COLOR = { claude: 'text-claude', codex: 'text-codex' } as const
/** On an ink pill the theme is inverted, so the mark takes the other theme's shade to keep its contrast. */
const PROVIDER_COLOR_ON_INK = { claude: 'text-claude-on-ink', codex: 'text-codex-on-ink' } as const

/** Brand-colored mark that tells Claude and Codex sessions apart; the label is for screen readers. */
export function ProviderIcon({ provider, onInk, className }: { provider: Provider; onInk?: boolean; className?: string }) {
  const Icon = PROVIDER_ICON[provider]
  return (
    <Icon
      className={cn(onInk ? PROVIDER_COLOR_ON_INK[provider] : PROVIDER_COLOR[provider], className)}
      role="img"
      aria-label={PROVIDER_LABEL[provider]}
    />
  )
}
