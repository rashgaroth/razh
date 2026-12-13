import { useState } from 'react'
import IconBack from '~icons/solar/arrow-left-linear'
import { Segmented } from '@/components/Segmented'
import { useDraft } from '@/hooks/useDraft'
import { api, apiError } from '@/lib/api'
import { projectName } from '@/lib/format'
import { cn } from '@/lib/utils'
import { AgentList } from '../agents/AgentList'
import { ChatTab, type ChatPick } from '../chat/ChatTab'
import { IconPicker } from '../IconPicker'
import { InboxTab } from '../inbox/InboxTab'
import { GROUPS, send, useCall, type WorkspaceDetail as Detail } from '../model'
import { ItemList } from '../tasks/ItemList'
import { SettingsPanel } from './SettingsPanel'
import { SetupPanel } from './SetupPanel'

export type Tab = 'chat' | 'tasks' | 'notes' | 'inbox' | 'agents' | 'setup' | 'settings'

/**
 * Text that looks like text until focused, saved on blur; Enter saves,
 * Escape puts the saved value back. A textarea sized to its content, so a long
 * description wraps on a narrow pane instead of being cut.
 */
function InlineField({
  value,
  onSave,
  label,
  placeholder,
  maxLength,
  className,
}: {
  value: string
  onSave: (next: string) => void
  label: string
  placeholder?: string
  maxLength: number
  className?: string
}) {
  const [draft, setDraft] = useDraft(value)
  return (
    <textarea
      rows={1}
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => draft.trim() !== value && onSave(draft.trim())}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault()
          e.currentTarget.blur()
        }
        if (e.key === 'Escape') setDraft(value)
      }}
      aria-label={label}
      placeholder={placeholder}
      maxLength={maxLength}
      className={cn(
        'field-sizing-content -mx-1.5 block w-[calc(100%+0.75rem)] resize-none rounded-md bg-transparent px-1.5 outline-none placeholder:text-ink-3 hover:bg-paper-2 focus:bg-paper-2',
        className,
      )}
    />
  )
}

/**
 * One workspace: its icon, name and description on top (each edited in
 * place), then the tabs. Chat fills the space below; the other tabs read as a
 * centered column.
 */
export function WorkspaceDetail({
  workspace: w,
  tab,
  onTab,
  pick,
  onPick,
  onBack,
  onRemoved,
}: {
  workspace: Detail
  tab: Tab
  onTab: (tab: Tab) => void
  pick: ChatPick
  onPick: (pick: ChatPick) => void
  onBack: () => void
  onRemoved: () => void
}) {
  const patch = useCall((p: Record<string, unknown>) => api(`/api/workspaces/${w.id}`, send('PATCH', p)))
  const needsYou = w.items.filter(GROUPS[0]!.has).length
  const toSort = w.inbox.filter((m) => m.state === 'pending' || m.state === 'error').length
  const running = w.items.filter((i) => i.status === 'running').length
  const waiting = w.items.filter((i) => i.status === 'waiting').length
  const [inboxOpen, setInboxOpen] = useState(false)
  // A chat (an agent's, or an inbox one) open on a narrow pane needs the height: the header keeps only the way back and the name.
  const compact = (tab === 'chat' && pick.open) || (tab === 'inbox' && inboxOpen) ? '@max-2xl:hidden' : undefined
  const openChat = (sessionId: string) => {
    const task = w.items.find((i) => i.sessionId === sessionId)
    onPick({ agentId: task?.assignee ?? undefined, sessionId, open: true })
    onTab('chat')
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="space-y-3 border-b border-hairline px-6 pt-4 pb-3 @max-md:px-4">
        <button
          type="button"
          onClick={onBack}
          className="pressable -ml-1 inline-flex items-center gap-1.5 rounded-md px-1 py-0.5 text-xs text-ink-3 hover:text-ink"
        >
          <IconBack className="size-3.5" />
          Workspaces
        </button>
        <div className="flex items-start gap-3">
          <div className={compact}>
            <IconPicker value={w.icon} onChange={(icon) => patch.mutate({ icon })} size="lg" />
          </div>
          <div className="min-w-0 flex-1">
            <InlineField
              value={w.name}
              label="Workspace name"
              maxLength={80}
              onSave={(name) => name && patch.mutate({ name })}
              className="min-h-7 text-lg leading-7 font-semibold"
            />
            <div className={compact}>
              <InlineField
                value={w.description}
                label="Description"
                placeholder={w.guideState === 'generating' ? 'Reading the folders…' : 'Add a description'}
                maxLength={240}
                onSave={(description) => patch.mutate({ description })}
                className="min-h-6 py-0.5 text-xs leading-5 text-ink-2"
              />
              <p className="mt-0.5 flex flex-wrap gap-x-3 text-2xs text-ink-3">
                <span className="font-mono">{w.folders.map((f) => projectName(f)).join(' + ')}</span>
                {w.guideState === 'generating' && <span>Writing CLAUDE.md…</span>}
                {w.guideState === 'error' && (
                  <button type="button" onClick={() => onTab('setup')} className="text-error underline underline-offset-2">
                    CLAUDE.md failed
                  </button>
                )}
              </p>
            </div>
          </div>
        </div>
        {patch.isError && <p className="text-2xs text-error">{apiError(patch.error)}</p>}
        {/* The strip scrolls sideways on a narrow pane; the badges hang outside each segment, so it pads for them. */}
        <div className="-mx-6 overflow-x-auto px-6 pt-1.5 [scrollbar-width:none] @max-2xl:mask-r-from-85% @max-md:-mx-4 @max-md:px-4">
          <Segmented
            label="Workspace section"
            value={tab}
            onChange={onTab}
            options={[
              {
                value: 'chat',
                label: 'Chat',
                badge: waiting || undefined,
                badgeLabel: 'waiting on you',
                dot: !waiting && running ? 'running' : undefined,
              },
              {
                value: 'tasks',
                label: 'Tasks',
                badge: needsYou,
                badgeLabel: 'need you',
              },
              { value: 'notes', label: 'Notes' },
              {
                value: 'inbox',
                label: 'Inbox',
                badge: toSort,
                badgeLabel: 'to sort',
              },
              { value: 'agents', label: 'Agents' },
              {
                value: 'setup',
                label: 'Setup',
                dot: w.guideState === 'error' ? 'error' : undefined,
                badgeLabel: w.guideState === 'error' ? 'CLAUDE.md failed' : undefined,
              },
              { value: 'settings', label: 'Settings' },
            ]}
          />
        </div>
      </header>

      <div className="min-h-0 flex-1">
        {tab === 'chat' ? (
          <ChatTab ws={w} pick={pick} onPick={onPick} onConfigure={() => onTab('agents')} />
        ) : tab === 'inbox' ? (
          <InboxTab workspace={w} open={inboxOpen} onOpenChange={setInboxOpen} onOpen={(item) => onTab(item.kind === 'note' ? 'notes' : 'tasks')} />
        ) : (
          <div className="h-full overflow-y-auto">
            <div className="mx-auto max-w-[80ch] px-6 py-5 @max-md:px-4">
              {(tab === 'tasks' || tab === 'notes') && (
                <ItemList
                  key={tab}
                  workspaceId={w.id}
                  kind={tab === 'tasks' ? 'task' : 'note'}
                  items={w.items}
                  agents={w.agents}
                  openChat={pick.sessionId}
                  onOpenChat={openChat}
                />
              )}
              {tab === 'agents' && <AgentList workspaceId={w.id} agents={w.agents} folders={w.folders} items={w.items} />}
              {tab === 'setup' && <SetupPanel workspace={w} onRemoved={onRemoved} />}
              {tab === 'settings' && <SettingsPanel workspace={w} />}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
