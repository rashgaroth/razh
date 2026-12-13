import { useState } from 'react'
import { actionButton, HoldButton } from '@/components/HoldButton'
import { Switch } from '@/components/ui/switch'
import { Segmented } from '@/components/Segmented'
import { api, apiError } from '@/lib/api'
import { cn } from '@/lib/utils'
import { send, useCall, type AgentMode, type WorkspaceDetail } from '../model'

/** The modes an agent session can start in, with what each means for agents rather than for a plain chat. */
const MODES: { value: AgentMode; label: string; hint: string }[] = [
  { value: 'default', label: 'Ask', hint: 'Merging, pushing other branches, deploying, scripts and sending data out wait for your approval.' },
  { value: 'acceptEdits', label: 'Auto-edit', hint: 'File edits in their folders go ahead without asking; commands that need you still ask.' },
  { value: 'bypassPermissions', label: 'Bypass', hint: 'Nothing asks. Chats and task runs merge, push and deploy on their own.' },
]

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`

/** The workspace's settings: the permission mode its agents start every new session in, whether inbox tasks start on their own, and deleting it. */
export function SettingsPanel({ workspace: w, onRemoved }: { workspace: WorkspaceDetail; onRemoved: () => void }) {
  const remove = useCall(() => api(`/api/workspaces/${w.id}`, send('DELETE')))
  const tasks = w.items.filter((i) => i.kind === 'task').length
  const notes = w.items.length - tasks
  const patch = useCall((p: { permissionMode: AgentMode }) => api(`/api/workspaces/${w.id}`, send('PATCH', p)))
  const autoRun = useCall((on: boolean) => api(`/api/workspaces/${w.id}`, send('PATCH', { autoRun: on })))
  const running = autoRun.variables !== undefined && !autoRun.isError ? autoRun.variables : w.autoRun
  // Bypass reaches unattended task runs too, so it is confirmed here first.
  const [confirming, setConfirming] = useState(false)
  // The pick shows at once; the workspace refetch catches up, and a failed save falls back to what is stored.
  const current = patch.variables && !patch.isError ? patch.variables.permissionMode : w.permissionMode
  const pick = (mode: AgentMode) => {
    setConfirming(false)
    if (mode !== current) patch.mutate({ permissionMode: mode })
  }

  return (
    <div className="space-y-6">
      <section className="space-y-2.5">
        <h3 className="text-2xs font-medium tracking-wide text-ink-3 uppercase">Permissions</h3>
        <p className="max-w-[60ch] text-xs text-ink-2">
          The mode every agent here starts a new chat or task run in, agents added later included. Sessions already open keep their own mode, and you can still
          change it in a chat&apos;s composer.
        </p>
        <Segmented
          label="Agent permission mode"
          value={confirming ? 'bypassPermissions' : current}
          options={MODES}
          onChange={(mode) => (mode === 'bypassPermissions' && current !== mode ? setConfirming(true) : pick(mode))}
        />
        {confirming ? (
          <div className="squircle flex flex-wrap items-center gap-x-3 gap-y-2 rounded-md bg-error/10 px-3 py-2.5">
            <p className="min-w-0 flex-1 text-2xs text-ink-2">
              Turn on Bypass for every agent in {w.name}? Task runs from the inbox will merge, push and deploy without a card. Folders and tools still hold.
            </p>
            <span className="flex gap-1.5">
              <button type="button" className={cn(actionButton, 'h-7 bg-error text-paper hover:bg-error/90')} onClick={() => pick('bypassPermissions')}>
                Turn on Bypass
              </button>
              <button type="button" className={cn(actionButton, 'h-7')} onClick={() => setConfirming(false)}>
                Cancel
              </button>
            </span>
          </div>
        ) : (
          <p className={cn('text-2xs', current === 'bypassPermissions' ? 'text-error' : 'text-ink-3')}>{MODES.find((m) => m.value === current)?.hint}</p>
        )}
        <p className="text-2xs text-ink-3">In every mode an agent stays inside its folders and tools. Plan is not offered: an agent cannot leave it.</p>
        {patch.isError && <p className="text-2xs text-error">{apiError(patch.error)}</p>}
      </section>

      <section className="space-y-2.5 border-t border-hairline pt-6">
        <h3 className="text-2xs font-medium tracking-wide text-ink-3 uppercase">Inbox</h3>
        <label className="flex cursor-pointer items-start gap-3">
          <span className="flex-1 space-y-0.5">
            <span className="block text-xs font-medium">Start agent tasks on their own</span>
            <span className="block max-w-[60ch] text-2xs text-ink-3">
              Off, a task the inbox gives an agent waits for your Run. Messages come from other people, so read a few before turning this on
              {current === 'bypassPermissions' ? ', and more so with Bypass on' : ''}.
            </span>
          </span>
          <Switch checked={running} onCheckedChange={(on) => autoRun.mutate(on)} aria-label="Start inbox tasks on their own" />
        </label>
        {autoRun.isError && <p className="text-2xs text-error">{apiError(autoRun.error)}</p>}
      </section>

      <section className="space-y-2.5 border-t border-hairline pt-6">
        <h3 className="text-2xs font-medium tracking-wide text-error uppercase">Delete workspace</h3>
        <p className="max-w-[60ch] text-xs text-ink-2">Deletes {w.name} and everything in it. Running chats and task runs stop first.</p>
        <ul className="max-w-[60ch] list-disc space-y-0.5 pl-4 text-2xs text-ink-2 marker:text-ink-3">
          <li>{plural(w.agents.length, 'agent')} and every chat and task run they had. The transcripts go to the Trash, where you can still recover them.</li>
          <li>
            {plural(tasks, 'task')}, {plural(notes, 'note')} and {plural(w.inbox.length, 'inbox message')} with their photos.
          </li>
          <li>Its CLAUDE.md and the agents&apos; worktrees.</li>
          <li>The WhatsApp groups it listens to. WhatsApp itself is unlinked too, unless another workspace still listens to a group.</li>
        </ul>
        <p className="max-w-[60ch] text-2xs text-ink-3">The project folders, and the agent branches in them, stay as they are.</p>
        <div className="pt-1">
          <HoldButton
            label={`Hold to delete ${w.name}`}
            busyLabel="Deleting…"
            busy={remove.isPending}
            onConfirm={() => remove.mutate(undefined, { onSuccess: onRemoved })}
          />
        </div>
        {remove.isError && <p className="text-2xs text-error">{apiError(remove.error)}</p>}
      </section>
    </div>
  )
}
