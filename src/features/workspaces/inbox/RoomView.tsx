import type { ComponentType, SVGProps } from 'react'
import IconBack from '~icons/solar/arrow-left-linear'
import IconTask from '~icons/solar/checklist-minimalistic-bold-duotone'
import IconLock from '~icons/solar/lock-keyhole-minimalistic-bold-duotone'
import IconNote from '~icons/solar/notes-bold-duotone'
import IconAsk from '~icons/solar/question-circle-bold-duotone'
import IconJoined from '~icons/solar/layers-minimalistic-bold-duotone'
import { timeAgo } from '@/lib/format'
import { cn } from '@/lib/utils'
import type { InboxMessage, Item } from '../model'
import { RoomTile } from './RoomList'
import { byDay, dayLabel, startsRun, type Room } from './rooms'

const clock = (ms: number) => new Date(ms).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })

/** Where an outcome opens, and how it reads. */
const BECAME: Record<'task' | 'duplicate' | 'note' | 'followup', { Icon: ComponentType<SVGProps<SVGSVGElement>>; label: string }> = {
  task: { Icon: IconTask, label: 'Task' },
  duplicate: { Icon: IconJoined, label: 'Joined task' },
  note: { Icon: IconNote, label: 'Note' },
  followup: { Icon: IconAsk, label: 'Asks you' },
}

/** What a message became, under its bubble: a state while it waits, else the task or note it made, which opens it. */
function Outcome({ m, items, onOpen }: { m: InboxMessage; items: Item[]; onOpen: (item: Item) => void }) {
  if (m.state === 'pending' || m.state === 'processing')
    return (
      <span className="inline-flex items-center gap-1.5 text-ink-3">
        <span
          aria-hidden
          className={cn(
            'size-1.5 rounded-full',
            m.state === 'processing' ? 'bg-running motion-safe:animate-[breathe_2.4s_var(--ease-in-out)_infinite]' : 'bg-waiting',
          )}
        />
        {m.state === 'processing' ? 'Sorting…' : 'Waiting to be sorted'}
      </span>
    )
  if (m.state === 'error') return <span className="text-error">Not sorted</span>
  const item = items.find((i) => i.id === m.itemId)
  if (!m.outcome || m.outcome === 'ignored' || !item)
    return <span className="text-ink-3">{m.outcome === 'ignored' || !m.outcome ? 'Ignored' : 'Its item was removed'}</span>
  const { Icon, label } = BECAME[m.outcome]
  return (
    <button
      type="button"
      onClick={() => onOpen(item)}
      title={`Open in ${item.kind === 'note' ? 'Notes' : 'Tasks'}`}
      className="pressable inline-flex min-w-0 items-center gap-1 rounded-md px-1 -mx-1 text-ink-2 transition-colors duration-150 hover:bg-paper-2 hover:text-ink"
    >
      <Icon className="size-3.5 shrink-0" aria-hidden />
      <span className="shrink-0 font-medium">{label}</span>
      <span className="truncate">{item.title}</span>
    </button>
  )
}

/** One message: the sender's name when a run starts, the bubble with its photos and text, then the time and what it became. */
function Message({ m, first, items, onOpen }: { m: InboxMessage; first: boolean; items: Item[]; onOpen: (item: Item) => void }) {
  return (
    <li className={cn('flex w-fit max-w-[min(60ch,88%)] flex-col items-start gap-1', first ? 'mt-3' : 'mt-1')}>
      {first && <span className="px-1 text-2xs font-medium text-ink-2">{m.sender}</span>}
      <div className={cn('squircle space-y-2 rounded-lg bg-paper-2 p-1.5', !m.images.length && 'px-3 py-2')}>
        {m.images.length > 0 && (
          <div className={cn('grid gap-1', m.images.length > 1 && 'grid-cols-2')}>
            {m.images.map((f) => (
              <a
                key={f}
                href={`/api/inbox/image/${f}`}
                target="_blank"
                rel="noreferrer"
                className="squircle pressable block overflow-hidden rounded-md bg-paper-3"
                aria-label={`Open the photo from ${m.sender}`}
              >
                <img src={`/api/inbox/image/${f}`} alt="" loading="lazy" className="max-h-72 w-full object-cover" />
              </a>
            ))}
          </div>
        )}
        {m.text && <p className={cn('text-xs leading-relaxed break-words whitespace-pre-wrap', m.images.length > 0 && 'px-1.5 pb-0.5')}>{m.text}</p>}
      </div>
      <p className="flex min-w-0 items-center gap-2 px-1 text-2xs">
        <time dateTime={new Date(m.receivedAt).toISOString()} className="shrink-0 text-ink-3 tabular">
          {clock(m.receivedAt)}
        </time>
        <span className="flex min-w-0">
          <Outcome m={m} items={items} onOpen={onOpen} />
        </span>
      </p>
    </li>
  )
}

/**
 * The right side of the inbox: one chat's messages as they arrived, oldest at
 * the top, each with what the inbox made of it. Read only: RAZH never writes
 * to WhatsApp. On a narrow pane it carries its own way back to the list.
 */
export function RoomView({ room, items, onBack, onOpen }: { room: Room; items: Item[]; onBack: () => void; onOpen: (item: Item) => void }) {
  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex items-center gap-2.5 border-b border-hairline px-4 py-2.5">
        <button
          type="button"
          onClick={onBack}
          aria-label="Back to chats"
          className="squircle pressable -ml-1 grid size-7 place-items-center rounded-md text-ink-3 hover:bg-paper-2 hover:text-ink @2xl:hidden"
        >
          <IconBack className="size-4" />
        </button>
        <RoomTile name={room.name} className="size-8" />
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-xs font-medium">{room.name}</h3>
          <p className="truncate text-2xs text-ink-3">
            {room.messages.length} message{room.messages.length === 1 ? '' : 's'} · last {timeAgo(room.last.receivedAt)}
          </p>
        </div>
      </header>

      {/* Reversed, so the chat opens at its newest message with no scrolling code. */}
      <div className="flex min-h-0 flex-1 flex-col-reverse overflow-y-auto">
        <div className="mx-auto w-full max-w-[80ch] px-6 pt-2 pb-5 @max-md:px-4">
          {byDay(room.messages).map(({ day, messages }) => (
            <section key={day} aria-label={dayLabel(day)}>
              <p className="mt-4 flex justify-center">
                <span className="rounded-full bg-paper-3 px-2.5 py-0.5 text-2xs font-medium text-ink-2">{dayLabel(day)}</span>
              </p>
              <ul>
                {messages.map((m, i) => (
                  <Message key={m.id} m={m} first={startsRun(m, messages[i - 1])} items={items} onOpen={onOpen} />
                ))}
              </ul>
            </section>
          ))}
        </div>
      </div>

      <p className="flex items-center justify-center gap-1.5 border-t border-hairline px-4 py-2.5 text-2xs text-ink-3">
        <IconLock className="size-3.5" aria-hidden />
        Read only. RAZH never sends anything to WhatsApp.
      </p>
    </div>
  )
}
