import { useState } from 'react'
import IconPlan from '~icons/solar/map-bold-duotone'
import type { Plan, PlanState } from './fromMessages'
import { cn } from '@/lib/utils'
import { Markdown } from '../blocks/Markdown'
import { Box } from './Box'
import { HUE } from './hue'
import { BoxDialog } from './BoxDialog'

/** Folded height of the body; a longer plan fades out, and opens whole in a dialog. */
const FOLDED = 260

const STATE: Record<PlanState, string> = {
  draft: 'Drafting',
  review: 'Waiting for review',
  approved: 'Approved',
  revising: 'Sent back',
}

/**
 * The session's plan: the draft Claude is writing in plan mode, or the one it
 * sent for review, with where that review stands. The plan's own title moves
 * to the header, its other headings step down to section size. A long plan
 * shows its start here and opens whole in a dialog.
 */
export function PlanBox({ plan }: { plan: Plan }) {
  const [open, setOpen] = useState(false)
  const title = /^#\s+(.+)$/m.exec(plan.text)?.[1]?.trim()
  const body = title ? plan.text.replace(/^#\s+.+\n*/m, '') : plan.text
  const long = body.length > 900

  const chip = (
    <span className="flex items-center gap-1.5 rounded-full bg-paper-2 px-2 py-0.5 text-2xs font-medium text-ink-2">
      {/* Waiting on the user is the one state that may draw the eye. */}
      {plan.state === 'review' && <span aria-hidden className="size-1.5 rounded-full bg-waiting" />}
      {STATE[plan.state]}
    </span>
  )
  const markdown = (size: string) => (
    <Markdown
      text={body}
      className={cn(
        'text-ink-2 [&_h1]:font-semibold [&_h2]:mt-4 [&_h2]:font-semibold [&_h2]:text-ink [&_h3]:font-medium [&_h3]:text-ink',
        size,
      )}
    />
  )

  return (
    <Box icon={IconPlan} hue={HUE.plan} title="Plan" meta={title} end={chip}>
      <div
        className={cn('overflow-hidden', long && '[mask-image:linear-gradient(to_bottom,black_55%,transparent)]')}
        style={long ? { maxHeight: FOLDED } : undefined}
      >
        {markdown('px-3 py-2.5 text-[13px] [&_h1]:text-sm [&_h2]:text-[13px] [&_h3]:text-[13px]')}
      </div>
      {long && (
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-haspopup="dialog"
          className="pressable w-full border-t border-hairline px-3 py-1.5 text-left text-2xs font-medium text-ink-3 transition-colors duration-150 hover:text-ink"
        >
          Show the whole plan
        </button>
      )}
      <BoxDialog open={open} onOpenChange={setOpen} icon={IconPlan} hue={HUE.plan} title="Plan" meta={title} end={chip}>
        <div className="mx-auto max-w-[72ch] px-6 py-5">{markdown('text-sm [&_h1]:text-base [&_h2]:text-sm [&_h3]:text-sm')}</div>
      </BoxDialog>
    </Box>
  )
}
