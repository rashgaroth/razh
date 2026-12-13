import { AnimatePresence, motion } from 'motion/react'
import { useState, type ComponentType, type SVGProps } from 'react'
import IconCheck from '~icons/solar/check-circle-bold'
import IconBypass from '~icons/solar/danger-triangle-bold'
import IconPlan from '~icons/solar/map-bold'
import IconEdit from '~icons/solar/pen-new-square-bold'
import IconAsk from '~icons/solar/shield-check-bold'
import { DropdownMenu as Primitive } from 'radix-ui'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { MODES } from '../new/prefs'
import type { PermissionMode } from '@/lib/ws'
import { cn } from '@/lib/utils'
import type { AppMode } from '../useLiveSession'

type Choice = Extract<AppMode, 'default' | 'acceptEdits' | 'bypassPermissions'>

/** Icon and hue per mode; plan has no row here (it is `/plan`), but the trigger shows it. */
const LOOK: Record<Choice | 'plan', { Icon: ComponentType<SVGProps<SVGSVGElement>>; tone: string }> = {
  default: { Icon: IconAsk, tone: 'text-running' },
  acceptEdits: { Icon: IconEdit, tone: 'text-mode-edit' },
  bypassPermissions: { Icon: IconBypass, tone: 'text-error' },
  plan: { Icon: IconPlan, tone: 'text-plan' },
}
const CHOICES = MODES.filter((m): m is (typeof MODES)[number] & { value: Choice } => m.value !== 'plan')

const ease = [0.23, 1, 0.32, 1] as const
const panel = { initial: { opacity: 0, filter: 'blur(2px)' }, animate: { opacity: 1, filter: 'blur(0px)' }, transition: { duration: 0.15, ease } }

/**
 * The permission mode of a Claude session, in the composer next to Attach:
 * the mode decides what happens to the message being written.
 * Plan shows here too: on (`mode` is plan), or typed as `/plan` (`planned`).
 * While plan mode is on, the list picks the mode it returns to once the plan
 * is approved (`afterPlan`), so Plan and Bypass work together; leaving plan
 * now is its own item. Bypass asks first, in the menu itself: turning it on
 * may restart the session's run. `busy` is a turn in progress, which a
 * restart would cut off. `locked` is why the mode cannot change here (a
 * workspace agent runs under its own policy): the menu still opens, says why,
 * and keeps every other mode off.
 */
export function ModeMenu({
  mode = 'default',
  planned,
  afterPlan,
  busy,
  onChange,
  onAfterPlan,
  locked,
}: {
  mode?: PermissionMode
  locked?: string
  planned?: boolean
  afterPlan?: PermissionMode
  busy: boolean
  onChange: (m: AppMode) => void
  onAfterPlan: (m: AppMode) => void
}) {
  const [open, setOpen] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const inPlan = mode === 'plan'
  const planLook = inPlan || !!planned
  // The calm list: the mode now, or in plan mode the one it returns to.
  const value = inPlan ? (afterPlan ?? 'default') : mode
  const pick = inPlan ? onAfterPlan : onChange
  const nameOf = (m: PermissionMode) => MODES.find((x) => x.value === m)?.label ?? m
  // A mode the app only shows (auto, dontAsk) reads as its name, with the Ask look.
  const shown = planLook ? 'plan' : mode in LOOK ? (mode as keyof typeof LOOK) : 'default'
  const { Icon, tone } = LOOK[shown]
  const label = inPlan ? `Plan, then ${nameOf(value)}` : planned ? `Plan for this message, then ${nameOf(mode)}` : nameOf(mode)
  const bypass = !planLook && mode === 'bypassPermissions'

  return (
    <DropdownMenu
      open={open}
      onOpenChange={(o) => {
        setOpen(o)
        if (!o) setConfirming(false)
      }}
    >
      {/* Icon only, sized like Attach; the mode's name is in the tooltip and the accessible label. */}
      <Tooltip>
        <TooltipTrigger asChild>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              aria-label={`Permission mode: ${label}`}
              className={cn(
                'squircle pressable grid size-7 shrink-0 place-items-center rounded-md outline-none',
                'transition-[background-color,box-shadow] duration-150 focus-visible:ring-1 focus-visible:ring-ink-3/50',
                // Plan and Bypass tint the control itself; the calm modes sit quiet like the other composer tools.
                planLook
                  ? 'bg-plan/12 hover:bg-plan/20'
                  : bypass
                    ? 'bg-error/12 ring-1 ring-error/35 hover:bg-error/18'
                    : 'hover:bg-paper-3 data-[state=open]:bg-paper-3',
              )}
            >
              <AnimatePresence mode="popLayout" initial={false}>
                <motion.span
                  key={shown}
                  initial={{ opacity: 0, transform: 'scale(0.8)', filter: 'blur(2px)' }}
                  animate={{ opacity: 1, transform: 'scale(1)', filter: 'blur(0px)' }}
                  exit={{ opacity: 0, transform: 'scale(0.8)', filter: 'blur(2px)', transition: { duration: 0.1 } }}
                  transition={{ duration: 0.18, ease }}
                  className="grid"
                >
                  <Icon className={cn('size-4', tone)} aria-hidden />
                </motion.span>
              </AnimatePresence>
            </button>
          </DropdownMenuTrigger>
        </TooltipTrigger>
        <TooltipContent side="top">{label}</TooltipContent>
      </Tooltip>
      <DropdownMenuContent
        side="top"
        align="start"
        sideOffset={8}
        onCloseAutoFocus={(e) => e.preventDefault()}
        className="squircle w-72 rounded-lg border-hairline bg-paper p-1 shadow-none duration-150 ease-out data-[state=closed]:duration-100"
      >
        <AnimatePresence mode="popLayout" initial={false}>
          {confirming ? (
            <motion.div key="confirm" {...panel}>
              <div className="flex gap-2.5 px-2 pt-1.5 pb-2">
                <IconBypass className="mt-px size-3.5 shrink-0 text-error" aria-hidden />
                <div className="space-y-1">
                  <p className="text-xs font-medium">Turn on Bypass?</p>
                  <p className="text-2xs text-ink-3">
                    {inPlan ? 'Once the plan is approved, Claude' : 'Claude'} runs every tool and command without asking. The session may
                    restart to allow it; the conversation stays.
                  </p>
                </div>
              </div>
              <DropdownMenuItem
                ref={(el) => el?.focus()}
                disabled={busy}
                onSelect={() => pick('bypassPermissions')}
                className="rounded-md bg-error/12 px-2 py-1.5 text-xs font-medium text-ink focus:bg-error/20 focus:text-ink"
              >
                {busy ? 'Finish or stop this turn first' : 'Turn on Bypass'}
              </DropdownMenuItem>
              <DropdownMenuItem
                onSelect={(e) => {
                  e.preventDefault()
                  setConfirming(false)
                }}
                className="mt-0.5 rounded-md px-2 py-1.5 text-xs focus:bg-paper-2"
              >
                Cancel
              </DropdownMenuItem>
            </motion.div>
          ) : (
            <motion.div key="list" {...panel}>
              <DropdownMenuLabel className="px-2 pt-1 pb-1.5 text-2xs font-medium text-ink-3">
                {locked ?? (inPlan ? 'Plan mode is on. Once you approve the plan:' : planned ? 'This message plans first, then:' : 'Permissions')}
              </DropdownMenuLabel>
              {/* Radix still calls onValueChange when a radio item's select is prevented, so Bypass is turned on
                  only by the confirm item below, never by picking its row. */}
              <DropdownMenuRadioGroup value={value} onValueChange={(v) => v !== 'bypassPermissions' && pick(v as Choice)}>
          {CHOICES.map((m) => {
            const look = LOOK[m.value]
            return (
              // The mode's icon leads the row; the picked one gets a check at the end instead of a radio dot.
              <Primitive.RadioItem
                key={m.value}
                value={m.value}
                disabled={!!locked && m.value !== value}
                // Bypass is confirmed first; preventing the select keeps the menu open (the group ignores the value).
                onSelect={m.value === 'bypassPermissions' && value !== 'bypassPermissions' ? (e) => (e.preventDefault(), setConfirming(true)) : undefined}
                className={cn(
                  'flex cursor-default items-start gap-2.5 rounded-md px-2 py-1.5 outline-none select-none',
                  'transition-colors duration-100 focus:bg-paper-2 data-[state=checked]:bg-paper-2',
                  m.danger && 'focus:bg-error/8 data-[state=checked]:bg-error/10',
                  'data-[disabled]:opacity-45',
                )}
              >
                <look.Icon className={cn('mt-px size-3.5 shrink-0', look.tone)} aria-hidden />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="text-xs font-medium">{m.label}</span>
                  <span className="text-2xs text-ink-3">{m.hint}</span>
                </span>
                <Primitive.ItemIndicator className="mt-px">
                  <IconCheck className="size-3.5 text-ink" aria-hidden />
                </Primitive.ItemIndicator>
              </Primitive.RadioItem>
            )
          })}
              </DropdownMenuRadioGroup>
              {inPlan && (
                <>
                  <DropdownMenuSeparator className="bg-hairline" />
                  <DropdownMenuItem onSelect={() => onChange(value as AppMode)} className="gap-2.5 rounded-md px-2 py-1.5 text-xs focus:bg-paper-2">
                    <IconPlan className="size-3.5 shrink-0 text-plan" aria-hidden />
                    <span className="flex-1">Leave plan mode now</span>
                  </DropdownMenuItem>
                </>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
