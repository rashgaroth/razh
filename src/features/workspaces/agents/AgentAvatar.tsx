import { cn } from '@/lib/utils'
import type { Agent } from '../model'

const SIZES = {
  sm: 'size-7 rounded-md',
  md: 'size-8 rounded-md',
  lg: 'size-10 rounded-lg',
}
/** An emoji fills most of its tile; a letter stays a letter. */
const EMOJI_SIZES = { sm: 'text-lg', md: 'text-xl', lg: 'text-2xl' }
const LETTER_SIZES = { sm: 'text-xs', md: 'text-sm', lg: 'text-base' }

/** The address of an agent's uploaded picture; the version in its avatar value makes each upload a new one. */
export const avatarUrl = (agent: Pick<Agent, 'id' | 'avatar'>) => {
  const version = agent.avatar.match(/^image:\w+:(\d+)$/)?.[1]
  return version ? `/api/agents/${agent.id}/avatar?v=${version}` : undefined
}

/** An agent's picture on a squircle: its uploaded image, its emoji, or the first letter of its name. */
export function AgentAvatar({
  agent,
  size = 'md',
  className,
}: {
  agent: Pick<Agent, 'id' | 'name' | 'avatar'>
  size?: keyof typeof SIZES
  className?: string
}) {
  const url = avatarUrl(agent)
  const base = cn('squircle grid shrink-0 place-items-center overflow-hidden select-none', SIZES[size], className)
  if (url) return <img src={url} alt="" aria-hidden draggable={false} className={cn(base, 'bg-paper-2 object-cover')} />
  if (agent.avatar)
    return (
      <span aria-hidden className={cn(base, 'bg-paper-2 leading-none', EMOJI_SIZES[size])}>
        {agent.avatar}
      </span>
    )
  return (
    <span aria-hidden className={cn(base, 'bg-paper-2 font-semibold text-ink-2', LETTER_SIZES[size])}>
      {agent.name.trim().charAt(0).toUpperCase() || '?'}
    </span>
  )
}
