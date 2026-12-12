import { AnimatePresence, motion } from 'motion/react'
import IconChat from '~icons/solar/chat-round-dots-bold-duotone'
import IconInbox from '~icons/solar/inbox-in-bold-duotone'
import IconPlay from '~icons/solar/play-bold'
import IconStop from '~icons/solar/stop-circle-bold-duotone'
import IconCheck from '~icons/solar/check-circle-bold-duotone'
import IconReopen from '~icons/solar/restart-bold-duotone'
import { actionButton, HoldButton } from '@/components/HoldButton'
import { useDraft } from '@/hooks/useDraft'
import { api, apiError } from '@/lib/api'
import { compact, timeAgo, usd } from '@/lib/format'
import { cn } from '@/lib/utils'
import { assigneeName, DWI, send, useCall, type Agent, type Item } from '../model'
import { AssigneeIcon, AssigneeMenu } from './AssigneeMenu'
import { TaskState } from './TaskState'

const ease = [0.23, 1, 0.32, 1] as const

/**
 * One task or note. The row reads at a glance (status, title, how many
 * reported it, who has it); pressing it opens the details in place: the
 * text, edited where it stands, what the run cost, and the actions that fit
 * the status. A task waiting on Dwi says so and opens its chat, where the
 * approval card is.
 */
export function ItemRow({ item, agents, open, active, onToggle, onOpenChat }: {
  item: Item
  agents: Agent[]
  open: boolean
  /** Its chat is the one open on the right. */
  active: boolean
  onToggle: () => void
  onOpenChat: (sessionId: string) => void
}) {
  const [title, setTitle] = useDraft(item.title)
  const [body, setBody] = useDraft(item.body)
  const patch = useCall((p: Record<string, unknown>) => api<Item>(`/api/items/${item.id}`, send('PATCH', p)))
  const act = useCall((what: 'run' | 'cancel') => api<Item>(`/api/items/${item.id}/${what}`, send('POST')))
  const remove = useCall(() => api(`/api/items/${item.id}`, send('DELETE')))
  const task = item.kind === 'task'
  const live = item.status === 'running' || item.status === 'waiting' || item.status === 'queued'
  const byAgent = !!item.assignee && item.assignee !== DWI
  const canRun = task && byAgent && !live && item.status !== 'done'
  const error = apiError(patch.error) ?? apiError(act.error) ?? apiError(remove.error)
  const meta = [
    `${item.origin === 'manual' ? 'Added' : item.origin === 'followup' ? 'Asked' : 'From the inbox'} ${timeAgo(item.createdAt)}`,
    item.tokens ? `${compact(item.tokens)} tokens` : undefined,
    item.costUsd ? usd(item.costUsd) : undefined,
  ]
    .filter(Boolean)
    .join(' · ')

  return (
    <li className={cn('squircle rounded-md transition-colors duration-150', open && 'bg-paper-2')}>
      <div className="flex items-center gap-2 pr-1.5">
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={open}
          className="pressable flex min-w-0 flex-1 items-center gap-2.5 rounded-md px-2 py-1.5 text-left outline-none hover:bg-paper-2 focus-visible:bg-paper-2 @max-md:flex-wrap @max-md:gap-x-3 @max-md:gap-y-1"
        >
          {task && <TaskState status={item.status} className="w-26 @max-md:w-auto" />}
          <span className={cn('min-w-0 flex-1 truncate text-xs @max-md:order-first @max-md:basis-full', item.status === 'done' && 'text-ink-3 line-through decoration-ink-3/50')}>{item.title}</span>
          {item.origin !== 'manual' && <IconInbox className="size-3.5 shrink-0 text-ink-3" aria-label="From the inbox" />}
          {item.reports > 1 && (
            <span className="shrink-0 rounded-full bg-paper-3 px-1.5 text-2xs font-medium text-ink-2 tabular" aria-label={`${item.reports} reports`}>
              ×{item.reports}
            </span>
          )}
          <span className="flex max-w-32 shrink-0 items-center gap-1 text-2xs text-ink-3">
            <AssigneeIcon assignee={item.assignee} />
            <span className="truncate">{assigneeName(item.assignee, agents)}</span>
          </span>
        </button>
        {item.sessionId && (
          <button
            type="button"
            onClick={() => onOpenChat(item.sessionId!)}
            aria-label="Open its chat"
            aria-pressed={active}
            className="squircle pressable grid size-7 shrink-0 place-items-center rounded-md text-ink-3 transition-colors duration-150 hover:bg-paper-3 hover:text-ink aria-pressed:bg-ink aria-pressed:text-paper"
          >
            <IconChat className="size-3.5" />
          </button>
        )}
      </div>

      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            initial={{ opacity: 0, transform: 'translateY(-4px)' }}
            animate={{ opacity: 1, transform: 'translateY(0px)' }}
            exit={{ opacity: 0, transition: { duration: 0.08 } }}
            transition={{ duration: 0.18, ease }}
            className="space-y-3 px-2.5 pt-1 pb-3"
          >
            {item.status === 'waiting' && item.sessionId && (
              <p className="flex items-center gap-2 text-2xs text-ink-2">
                <span className="size-1.5 shrink-0 rounded-full bg-waiting" aria-hidden />
                The agent asked to do something only you can allow.
                <button type="button" onClick={() => onOpenChat(item.sessionId!)} className="font-medium text-ink underline underline-offset-2">
                  Review it
                </button>
              </p>
            )}
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              onBlur={() => title.trim() && title.trim() !== item.title && patch.mutate({ title: title.trim() })}
              onKeyDown={(e) => {
                if (e.key === 'Enter') e.currentTarget.blur()
                if (e.key === 'Escape') setTitle(item.title)
              }}
              aria-label="Title"
              maxLength={160}
              className="w-full rounded-md bg-transparent text-sm font-medium outline-none focus:bg-paper focus:px-1.5"
            />
            <textarea
              value={body}
              onChange={(e) => setBody(e.target.value)}
              onBlur={() => body !== item.body && patch.mutate({ body })}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) e.currentTarget.blur()
                if (e.key === 'Escape') setBody(item.body)
              }}
              placeholder={task ? 'What should be done, where, and how to check it' : 'Details'}
              aria-label="Details"
              className="squircle field-sizing-content max-h-[40vh] min-h-16 w-full resize-none rounded-md bg-paper px-2.5 py-2 text-xs leading-relaxed outline-none placeholder:text-ink-3 focus:ring-1 focus:ring-ink-3/40"
            />
            {item.error && <p className="text-2xs text-error">{item.error}</p>}
            <div className="flex flex-wrap items-center gap-1.5">
              <AssigneeMenu agents={agents} value={item.assignee} onChange={(assignee) => patch.mutate({ assignee })}>
                <button type="button" className={actionButton} disabled={item.status === 'running' || item.status === 'waiting'}>
                  <AssigneeIcon assignee={item.assignee} className="text-ink-3" />
                  {assigneeName(item.assignee, agents)}
                </button>
              </AssigneeMenu>
              {canRun && (
                <button type="button" className={cn(actionButton, 'bg-ink text-paper hover:bg-ink/90')} disabled={act.isPending} onClick={() => act.mutate('run')}>
                  <IconPlay className="size-3" />
                  {item.status === 'open' ? 'Run' : 'Run again'}
                </button>
              )}
              {live && (
                <button type="button" className={actionButton} disabled={act.isPending} onClick={() => act.mutate('cancel')}>
                  <IconStop className="size-3.5" />
                  {item.status === 'queued' ? 'Take out of line' : 'Stop'}
                </button>
              )}
              {task && !live && item.status !== 'done' && (
                <button type="button" className={actionButton} disabled={patch.isPending} onClick={() => patch.mutate({ status: 'done' })}>
                  <IconCheck className="size-3.5" />
                  Done
                </button>
              )}
              {task && item.status === 'done' && (
                <button type="button" className={actionButton} disabled={patch.isPending} onClick={() => patch.mutate({ status: 'open' })}>
                  <IconReopen className="size-3.5" />
                  Reopen
                </button>
              )}
              <span className="ml-auto">
                <HoldButton label="Hold to delete" busyLabel="Deleting…" busy={remove.isPending} onConfirm={() => remove.mutate()} />
              </span>
            </div>
            <p className="text-2xs text-ink-3 tabular">{meta}</p>
            {error && <p className="text-2xs text-error">{error}</p>}
          </motion.div>
        )}
      </AnimatePresence>
    </li>
  )
}
