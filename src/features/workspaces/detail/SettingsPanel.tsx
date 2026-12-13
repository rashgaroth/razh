import { useState } from 'react'
import { actionButton } from '@/components/HoldButton'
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

/** The workspace's settings: for now, the permission mode its agents start every new session in. */
export function SettingsPanel({ workspace: w }: { workspace: WorkspaceDetail }) {
  const patch = useCall((p: { permissionMode: AgentMode }) => api(`/api/workspaces/${w.id}`, send('PATCH', p)))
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
    </div>
  )
}
