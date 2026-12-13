import { useState } from 'react'
import IconInbox from '~icons/solar/inbox-bold-duotone'
import IconSort from '~icons/solar/magic-stick-3-bold-duotone'
import IconRetry from '~icons/solar/restart-bold-duotone'
import { EmptyState } from '@/components/EmptyState'
import { actionButton } from '@/components/HoldButton'
import { Segmented } from '@/components/Segmented'
import { api, apiError } from '@/lib/api'
import { cn } from '@/lib/utils'
import { send, useCall, useWhatsApp, type Item, type WorkspaceDetail } from '../model'
import { Connections } from './Connections'
import { RoomList } from './RoomList'
import { roomsOf } from './rooms'
import { RoomView } from './RoomView'

type View = 'messages' | 'connections'

/**
 * The Inbox tab: Messages reads like a chat app (the chats the inbox heard
 * from on the left, the picked one's messages on the right, read only), and
 * Connections links WhatsApp and picks the groups. Below 42rem the two sides
 * of Messages take turns, as in the Chat tab.
 */
export function InboxTab({
  workspace: w,
  open,
  onOpenChange,
  onOpen,
}: {
  workspace: WorkspaceDetail
  /** On a narrow pane, whether the picked chat covers the list. */
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Opens the task or note a message became. */
  onOpen: (item: Item) => void
}) {
  const wa = useWhatsApp().data
  const rooms = roomsOf(w.inbox)
  const unlinked = !!wa && wa.state !== 'open'
  // With nothing to read yet and no link, the tab opens where the work is.
  const [view, setView] = useState<View>(() => (rooms.length === 0 ? 'connections' : 'messages'))
  const [roomId, setRoomId] = useState<string>()
  const room = rooms.find((r) => r.id === roomId) ?? rooms[0]
  const process = useCall(() => api(`/api/workspaces/${w.id}/inbox/process`, send('POST')))
  const retry = useCall(() => api(`/api/workspaces/${w.id}/inbox/retry`, send('POST')))
  const pending = w.inbox.filter((m) => m.state === 'pending').length
  const failed = w.inbox.filter((m) => m.state === 'error').length

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex flex-wrap items-center gap-2 border-b border-hairline px-4 py-2 @max-md:px-3">
        <Segmented
          label="Inbox section"
          value={view}
          onChange={setView}
          options={[
            { value: 'messages', label: 'Messages', badge: pending + failed, badgeLabel: 'to sort' },
            {
              value: 'connections',
              label: 'Connections',
              dot: unlinked && w.groups.length > 0 ? 'error' : undefined,
              badgeLabel: unlinked ? 'not linked' : undefined,
            },
          ]}
        />
        {view === 'messages' && (
          <span className="ml-auto flex items-center gap-1">
            {failed > 0 && (
              <button type="button" className={cn(actionButton, 'h-7')} disabled={retry.isPending} onClick={() => retry.mutate()}>
                <IconRetry className="size-3.5" />
                Retry {failed}
              </button>
            )}
            {pending > 0 && (
              <button type="button" className={cn(actionButton, 'h-7')} disabled={process.isPending} onClick={() => process.mutate()}>
                <IconSort className="size-3.5" />
                Sort {pending} now
              </button>
            )}
          </span>
        )}
      </div>
      {(process.isError || retry.isError) && <p className="px-4 pt-2 text-2xs text-error">{apiError(process.error) ?? apiError(retry.error)}</p>}

      <div className="min-h-0 flex-1">
        {view === 'connections' ? (
          <div className="h-full overflow-y-auto">
            <Connections workspace={w} />
          </div>
        ) : !room ? (
          <div className="flex h-full flex-col items-center justify-center gap-1">
            <EmptyState icon={IconInbox} hue={200} title="No messages yet" className="flex-none">
              Messages from the WhatsApp groups this workspace listens to show here, with the task or note each became.
            </EmptyState>
            <button type="button" className={actionButton} onClick={() => setView('connections')}>
              Open Connections
            </button>
          </div>
        ) : (
          <div className="flex h-full min-h-0">
            <div className={cn('w-80 shrink-0 border-r border-hairline @max-2xl:w-full @max-2xl:border-r-0', open && '@max-2xl:hidden')}>
              <RoomList
                rooms={rooms}
                roomId={room.id}
                onPick={(id) => {
                  setRoomId(id)
                  onOpenChange(true)
                }}
              />
            </div>
            <div className={cn('min-w-0 flex-1', !open && '@max-2xl:hidden')}>
              <RoomView key={room.id} room={room} items={w.items} onBack={() => onOpenChange(false)} onOpen={onOpen} />
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
