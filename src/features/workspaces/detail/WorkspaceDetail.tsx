import { Segmented } from '@/components/Segmented'
import { useDraft } from '@/hooks/useDraft'
import { api, apiError } from '@/lib/api'
import { projectName } from '@/lib/format'
import { AgentList } from '../agents/AgentList'
import { InboxPanel } from '../inbox/InboxPanel'
import { GROUPS, send, useCall, type WorkspaceDetail as Detail } from '../model'
import { ItemList } from '../tasks/ItemList'
import { SetupPanel } from './SetupPanel'

export type Tab = 'tasks' | 'notes' | 'agents' | 'inbox' | 'setup'

/** One workspace: its name and folders on top, then Tasks, Notes, Agents, Inbox and Setup. */
export function WorkspaceDetail({ workspace: w, tab, onTab, openChat, onOpenChat, onRemoved }: {
  workspace: Detail
  tab: Tab
  onTab: (tab: Tab) => void
  openChat?: string
  onOpenChat: (sessionId: string) => void
  onRemoved: () => void
}) {
  const [name, setName] = useDraft(w.name)
  const rename = useCall((next: string) => api(`/api/workspaces/${w.id}`, send('PATCH', { name: next })))
  const needsYou = w.items.filter(GROUPS[0]!.has).length
  const pending = w.inbox.filter((m) => m.state === 'pending' || m.state === 'error').length
  const running = w.items.filter((i) => i.status === 'running' || i.status === 'waiting').length

  return (
    <div className="mx-auto max-w-[80ch] space-y-5 px-6 py-5">
      <header className="space-y-2">
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          onBlur={() => name.trim() && name.trim() !== w.name && rename.mutate(name.trim())}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur()
            if (e.key === 'Escape') setName(w.name)
          }}
          aria-label="Workspace name"
          maxLength={80}
          className="w-full rounded-md bg-transparent text-lg font-semibold outline-none focus:bg-paper-2 focus:px-1.5"
        />
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-2xs text-ink-3">
          <span className="font-mono">{w.folders.map((f) => projectName(f)).join(' + ')}</span>
          <span>
            {w.agents.length} agent{w.agents.length === 1 ? '' : 's'}
            {running > 0 && `, ${running} working`}
          </span>
          {w.guideState === 'generating' && <span>Writing CLAUDE.md…</span>}
          {w.guideState === 'error' && (
            <button type="button" onClick={() => onTab('setup')} className="text-error underline underline-offset-2">
              CLAUDE.md failed
            </button>
          )}
        </p>
        {rename.isError && <p className="text-2xs text-error">{apiError(rename.error)}</p>}
      </header>

      <Segmented
        label="Workspace section"
        value={tab}
        onChange={onTab}
        options={[
          { value: 'tasks', label: 'Tasks', badge: needsYou, badgeLabel: 'need you' },
          { value: 'notes', label: 'Notes' },
          { value: 'agents', label: 'Agents', dot: running ? 'running' : undefined, badgeLabel: running ? 'working' : undefined },
          { value: 'inbox', label: 'Inbox', badge: pending, badgeLabel: 'to sort' },
          { value: 'setup', label: 'Setup', dot: w.guideState === 'error' ? 'error' : undefined, badgeLabel: w.guideState === 'error' ? 'CLAUDE.md failed' : undefined },
        ]}
      />

      {(tab === 'tasks' || tab === 'notes') && (
        <ItemList key={tab} workspaceId={w.id} kind={tab === 'tasks' ? 'task' : 'note'} items={w.items} agents={w.agents} openChat={openChat} onOpenChat={onOpenChat} />
      )}
      {tab === 'agents' && <AgentList workspaceId={w.id} agents={w.agents} folders={w.folders} items={w.items} />}
      {tab === 'inbox' && <InboxPanel workspace={w} />}
      {tab === 'setup' && <SetupPanel workspace={w} onRemoved={onRemoved} />}
    </div>
  )
}
