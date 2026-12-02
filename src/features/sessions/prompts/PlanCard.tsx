import { motion } from 'motion/react'
import { useEffect, useRef, useState } from 'react'
import IconBypass from '~icons/solar/danger-triangle-bold'
import IconPlan from '~icons/solar/map-bold'
import type { Approval, PermissionMode } from '@/lib/ws'
import { Markdown } from '../blocks/Markdown'

const ease = [0.23, 1, 0.32, 1] as const

/** What working looks like once the plan is approved, by the mode the session returns to. */
const NEXT: Partial<Record<PermissionMode, string>> = {
  bypassPermissions: 'Edits and commands run without asking.',
  acceptEdits: 'Edits apply without asking; commands still ask.',
}

/** Claude's ExitPlanMode: the plan to read, then approve or send back. */
export function PlanCard({
  approval,
  afterPlan,
  focused,
  onDecide,
}: {
  approval: Approval
  /** The mode approving returns to; the server applies it. */
  afterPlan?: PermissionMode
  focused: boolean
  onDecide: (decision: 'allow' | 'deny', message?: string) => void
}) {
  const [revising, setRevising] = useState(false)
  const [note, setNote] = useState('')
  const approveRef = useRef<HTMLButtonElement>(null)
  const bypass = afterPlan === 'bypassPermissions'

  useEffect(() => {
    if (focused) approveRef.current?.focus({ preventScroll: true })
  }, [focused])

  return (
    <motion.div
      layout="position"
      initial={{ opacity: 0, transform: 'translateY(6px) scale(0.98)' }}
      animate={{ opacity: 1, transform: 'translateY(0px) scale(1)' }}
      exit={{ opacity: 0, transform: 'scale(0.98)', transition: { duration: 0.12 } }}
      transition={{ duration: 0.22, ease }}
      style={{ transformOrigin: 'bottom center' }}
      role="group"
      aria-label="Review Claude's plan"
      className="squircle rounded-lg border border-plan/35 bg-paper"
    >
      <header className="flex items-center gap-2 px-4 pt-3">
        <IconPlan className="size-4 shrink-0 text-plan" />
        <p className="text-xs font-medium">Claude's plan</p>
        <span className="text-2xs text-ink-3">Ready for review</span>
      </header>

      <div className="px-4 pt-2 pb-4">
        {/* The card already names the plan, so its own headings step down to section size. */}
        <Markdown
          text={String(approval.input.plan ?? '')}
          className="[&_h1]:text-base [&_h1]:font-semibold [&_h2]:mt-5 [&_h2]:text-sm [&_h2]:font-semibold [&_h3]:text-sm [&_h3]:font-medium"
        />
      </div>

      {/* Sticks to the bottom of the chat while a long plan scrolls past, so the decision is always in reach. */}
      <footer className="squircle sticky bottom-0 rounded-b-lg border-t border-hairline bg-paper px-4 py-2.5">
        {revising ? (
          <form
            className="flex items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault()
              onDecide('deny', note.trim() || 'Keep planning. The user did not approve this plan yet.')
            }}
          >
            <input
              autoFocus
              value={note}
              onChange={(e) => setNote(e.target.value)}
              onKeyDown={(e) => e.key === 'Escape' && setRevising(false)}
              placeholder="What should change? (optional)"
              aria-label="What should change in the plan"
              autoComplete="off"
              className="h-7 flex-1 rounded-md bg-paper-2 px-2.5 text-xs outline-none placeholder:text-ink-3 focus:ring-1 focus:ring-ink-3/40"
            />
            <button type="submit" className="pressable h-7 rounded-md bg-ink px-3 text-2xs font-medium text-paper">
              Send back
            </button>
            <button
              type="button"
              onClick={() => setRevising(false)}
              className="pressable h-7 rounded-md px-2.5 text-2xs font-medium text-ink-3 hover:bg-paper-2 hover:text-ink"
            >
              Cancel
            </button>
          </form>
        ) : (
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              ref={approveRef}
              type="button"
              onClick={() => onDecide('allow')}
              className="pressable inline-flex h-7 items-center gap-1.5 rounded-md bg-ink px-3 text-2xs font-medium text-paper"
            >
              {bypass && <IconBypass aria-hidden className="-ml-0.5 size-3.5 text-error" />}
              {bypass ? 'Approve & bypass' : 'Approve plan'}
            </button>
            <button
              type="button"
              onClick={() => setRevising(true)}
              className="pressable h-7 rounded-md px-3 text-2xs font-medium text-ink-3 hover:bg-paper-2 hover:text-ink"
            >
              Keep planning…
            </button>
            {afterPlan && NEXT[afterPlan] && <span className="ml-auto text-2xs text-ink-3">{NEXT[afterPlan]}</span>}
          </div>
        )}
      </footer>
    </motion.div>
  )
}
