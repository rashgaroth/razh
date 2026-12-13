import { timeAgo } from '@/lib/format'
import { cn } from '@/lib/utils'
import type { Room } from './rooms'

/** The last message of a room in one line: who, then what (a photo when there is no text). */
function preview(room: Room) {
  const { sender, text, images } = room.last
  const what = text.trim() || (images.length > 1 ? `${images.length} photos` : images.length ? 'Photo' : '')
  return `${sender}: ${what}`
}

/** The room's mark: its first letter on a quiet tile, inverted when picked. */
export function RoomTile({ name, picked, className }: { name: string; picked?: boolean; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        'squircle grid size-9 shrink-0 place-items-center rounded-md text-xs font-semibold uppercase',
        picked ? 'bg-ink text-paper' : 'bg-paper-2 text-ink-2',
        className,
      )}
    >
      {[...name.trim()][0] ?? '#'}
    </span>
  )
}

/**
 * The left side of the inbox: every chat it heard from, the most recent
 * first, with its last message and what is still waiting to be sorted.
 */
export function RoomList({ rooms, roomId, onPick }: { rooms: Room[]; roomId?: string; onPick: (id: string) => void }) {
  return (
    <nav aria-label="Chats" className="h-full overflow-y-auto p-2">
      <ul className="space-y-0.5">
        {rooms.map((r) => {
          const picked = r.id === roomId
          return (
            <li key={r.id}>
              <button
                type="button"
                onClick={() => onPick(r.id)}
                aria-current={picked ? 'true' : undefined}
                className={cn(
                  'pressable flex w-full items-center gap-2.5 rounded-md px-2 py-2 text-left outline-none transition-colors duration-150',
                  picked ? 'bg-paper-2' : 'hover:bg-paper-2 focus-visible:bg-paper-2',
                )}
              >
                <RoomTile name={r.name} picked={picked} />
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="flex items-baseline gap-2">
                    <span className="min-w-0 flex-1 truncate text-xs font-medium">{r.name}</span>
                    <span className="shrink-0 text-2xs text-ink-3 tabular">{timeAgo(r.last.receivedAt)}</span>
                  </span>
                  <span className="flex items-center gap-2">
                    <span className="min-w-0 flex-1 truncate text-2xs text-ink-3">{preview(r)}</span>
                    {r.failed > 0 ? (
                      <span className="shrink-0 rounded-full bg-error/12 px-1.5 text-2xs font-medium text-error tabular">{r.failed} not sorted</span>
                    ) : (
                      r.toSort > 0 && (
                        <span className="shrink-0 rounded-full bg-paper-3 px-1.5 text-2xs font-medium text-ink-2 tabular">{r.toSort} to sort</span>
                      )
                    )}
                  </span>
                </span>
              </button>
            </li>
          )
        })}
      </ul>
    </nav>
  )
}
