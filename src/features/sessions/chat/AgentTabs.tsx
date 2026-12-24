import { motion } from 'motion/react'
import { useId } from 'react'
import IconChat from '~icons/solar/chat-round-dots-bold-duotone'
import { PillTab, RunTab } from '@/components/PillTab'
import type { SubAgent } from '@/lib/ws'

const ease = [0.23, 1, 0.32, 1] as const

/** The DOM id of an agent's tab, or the chat's. */
const agentTabId = (id?: string) => `agent-tab-${id ?? 'main'}`

/**
 * The strip under the chat header while the session has agents, like a
 * browser's tabs: the chat first, then one tab per agent of the latest turn
 * with its state dot, what it was asked, and its type. A finished agent's tab
 * can be closed.
 */
export function AgentTabs({ agents, open, onOpen, onClose }: { agents: SubAgent[]; open?: string; onOpen: (id?: string) => void; onClose: (id: string) => void }) {
  const pill = useId()
  return (
    <motion.div
      role="tablist"
      aria-label="Agents"
      initial={{ opacity: 0, transform: 'translateY(-4px)' }}
      animate={{ opacity: 1, transform: 'translateY(0px)' }}
      transition={{ duration: 0.15, ease }}
      className="flex h-10 shrink-0 items-center gap-0.5 overflow-x-auto border-b border-hairline px-4 [scrollbar-width:none] @max-md/chat:px-2"
    >
      <PillTab id={agentTabId()} selected={!open} pill={pill} onSelect={() => onOpen(undefined)}>
        <IconChat className="size-3.5 shrink-0" aria-hidden />
        Chat
      </PillTab>
      {agents.map((a) => (
        <RunTab
          key={a.id}
          id={agentTabId(a.id)}
          selected={a.id === open}
          pill={pill}
          state={a.status}
          title={a.description}
          tail={a.type}
          onSelect={() => onOpen(a.id)}
          onClose={() => onClose(a.id)}
        />
      ))}
    </motion.div>
  )
}
