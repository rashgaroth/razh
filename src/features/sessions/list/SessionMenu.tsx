import type { ReactNode } from 'react'
import IconCheck from '~icons/solar/check-read-linear'
import IconArchive from '~icons/solar/archive-down-minimlistic-bold-duotone'
import IconUnarchive from '~icons/solar/archive-up-minimlistic-bold-duotone'
import IconPin from '~icons/solar/pin-bold-duotone'
import IconRead from '~icons/solar/letter-opened-bold-duotone'
import IconUnread from '~icons/solar/letter-unread-bold-duotone'
import IconUnpin from '~icons/solar/pin-off-bold-duotone'
import IconTrash from '~icons/solar/trash-bin-trash-bold-duotone'
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuLabel,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from '@/components/ui/context-menu'
import type { SessionRow } from '@/lib/types'
import { useHold } from '@/hooks/useHold'
import { cn } from '@/lib/utils'
import { TAGS, type TagColor } from './folderTags'

export type ManageAction = 'archive' | 'unarchive' | 'delete'
export type OnManage = (action: ManageAction, rows: SessionRow[]) => void

const content = 'squircle min-w-52 rounded-lg border-hairline bg-paper p-1 shadow-none duration-150'
const item = 'gap-2 rounded-md px-2 py-1.5 text-xs focus:bg-paper-2 [&_svg]:size-3.5 [&_svg]:text-ink-3'

/** A session that cannot be touched right now: its CLI is still writing the transcript. */
const isBusy = (s: SessionRow) => s.livePid !== undefined || s.runStatus === 'running' || s.runStatus === 'waiting'

function HoldToDelete({ label, onConfirm, disabled }: { label: string; onConfirm: () => void; disabled?: boolean }) {
  const { holding, handlers, fill } = useHold(onConfirm)
  return (
    <ContextMenuItem
      variant="destructive"
      disabled={disabled}
      // Selecting would close the menu; the hold decides instead.
      onSelect={(e) => e.preventDefault()}
      {...handlers}
      className={cn(item, 'relative overflow-hidden text-error focus:bg-error/8 focus:text-error [&_svg]:text-error')}
    >
      <span aria-hidden className="absolute inset-0 bg-error/18" style={fill} />
      <IconTrash className="relative" />
      <span className="relative flex-1">{holding ? 'Keep holding…' : label}</span>
      <span className="relative text-2xs text-error/70">Hold</span>
    </ContextMenuItem>
  )
}

function Menu({
  children,
  title,
  rows,
  onManage,
  pin,
  read,
  tag,
}: {
  children: ReactNode
  title: string
  rows: SessionRow[]
  onManage: OnManage
  pin?: { pinned: boolean; toggle: () => void }
  read?: { unread: boolean; toggle: () => void }
  /** The folder's color tag, for a project's menu. */
  tag?: { color?: TagColor; pick: (color: TagColor | null) => void }
}) {
  const free = rows.filter((r) => !isBusy(r))
  const busy = rows.length - free.length
  const archived = free.length > 0 && free.every((r) => r.archived)
  const count = rows.length > 1 ? `${free.length} ${free.length === 1 ? 'session' : 'sessions'}` : ''
  const run = (action: ManageAction) => {
    // Radix's context menu has no controlled `open`; a held delete closes it the way Escape does.
    if (action === 'delete') document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    onManage(action, free)
  }

  return (
    <ContextMenu modal={false}>
      <ContextMenuTrigger asChild>{children}</ContextMenuTrigger>
      <ContextMenuContent className={content}>
        <ContextMenuLabel className="truncate px-2 pt-1 pb-1.5 text-2xs font-medium text-ink-3">{title}</ContextMenuLabel>
        {tag && (
          <>
            {/* Finder's tag row: picking a color closes the menu; the picked one carries a check. */}
            <div role="group" aria-label="Folder color" className="flex items-center gap-0.5 px-1 pb-1">
              {TAGS.map((t) => (
                <ContextMenuItem
                  key={t.color}
                  aria-label={`${t.label}${tag.color === t.color ? ', current' : ''}`}
                  onSelect={() => tag.pick(t.color)}
                  className="grid size-6 place-items-center rounded-full p-0 focus:bg-paper-2"
                >
                  <span className={cn('grid size-3.5 place-items-center rounded-full', t.dot)}>
                    {tag.color === t.color && <IconCheck className="size-2.5 text-paper" />}
                  </span>
                </ContextMenuItem>
              ))}
              {tag.color && (
                <ContextMenuItem aria-label="Remove color" onSelect={() => tag.pick(null)} className="grid size-6 place-items-center rounded-full p-0 focus:bg-paper-2">
                  <span className="grid size-3.5 place-items-center rounded-full ring-1 ring-inset ring-hairline">
                    <span className="h-px w-2.5 -rotate-45 bg-ink-3" />
                  </span>
                </ContextMenuItem>
              )}
            </div>
            <ContextMenuSeparator className="bg-hairline" />
          </>
        )}
        {pin && (
          <ContextMenuItem className={cn(item, '[&_svg]:text-pin')} onSelect={pin.toggle}>
            {pin.pinned ? <IconUnpin /> : <IconPin />}
            <span className="flex-1">{pin.pinned ? 'Unpin' : 'Pin'}</span>
          </ContextMenuItem>
        )}
        {read && (
          <ContextMenuItem className={cn(item, '[&_svg]:text-unread')} onSelect={read.toggle}>
            {read.unread ? <IconRead /> : <IconUnread />}
            <span className="flex-1">{read.unread ? 'Mark as read' : 'Mark as unread'}</span>
          </ContextMenuItem>
        )}
        <ContextMenuItem
          className={cn(item, '[&_svg]:text-archive')}
          disabled={free.length === 0}
          onSelect={() => run(archived ? 'unarchive' : 'archive')}
        >
          {archived ? <IconUnarchive /> : <IconArchive />}
          <span className="flex-1">{archived ? 'Unarchive' : 'Archive'}</span>
          {count && <span className="text-2xs text-ink-3 tabular">{count}</span>}
        </ContextMenuItem>
        <ContextMenuSeparator className="bg-hairline" />
        <HoldToDelete label={rows.length > 1 ? `Delete ${count}` : 'Delete'} disabled={free.length === 0} onConfirm={() => run('delete')} />
        {busy > 0 && (
          <p className="px-2 pt-1.5 pb-1 text-2xs text-ink-3">
            {rows.length === 1 ? 'Running or open in a terminal, so it is left alone.' : `${busy} running or open in a terminal are left alone.`}
          </p>
        )}
      </ContextMenuContent>
    </ContextMenu>
  )
}

/** Right-click menu for one session. */
export function SessionMenu({
  row,
  onManage,
  pinned,
  onPin,
  unread,
  onRead,
  children,
}: {
  row: SessionRow
  onManage: OnManage
  pinned: boolean
  onPin: () => void
  unread: boolean
  onRead: () => void
  children: ReactNode
}) {
  return (
    <Menu title={row.summary} rows={[row]} onManage={onManage} pin={{ pinned, toggle: onPin }} read={{ unread, toggle: onRead }}>
      {children}
    </Menu>
  )
}

/** Right-click menu for every listed session of one project. */
export function GroupMenu({
  name,
  rows,
  onManage,
  tag,
  children,
}: {
  name: string
  rows: SessionRow[]
  onManage: OnManage
  tag: { color?: TagColor; pick: (color: TagColor | null) => void }
  children: ReactNode
}) {
  return (
    <Menu title={name} rows={rows} onManage={onManage} tag={tag}>
      {children}
    </Menu>
  )
}
