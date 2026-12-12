import { useState } from 'react'
import { actionButton } from '@/components/HoldButton'
import { api, apiError } from '@/lib/api'
import { projectName } from '@/lib/format'
import { cn } from '@/lib/utils'
import { send, useCall, type Workspace } from '../model'
import { FoldersField } from './FoldersField'

/** Making a workspace: a name and up to three folders. Its CLAUDE.md is written in the background once it exists. */
export function NewWorkspace({ onCreated, onCancel }: { onCreated: (id: string) => void; onCancel: () => void }) {
  const [name, setName] = useState('')
  const [folders, setFolders] = useState<string[]>([])
  const create = useCall((body: { name: string; folders: string[] }) => api<Workspace>('/api/workspaces', send('POST', body)))
  // An untouched name follows the first folder, so picking one folder is enough.
  const shownName = name || (folders[0] ? projectName(folders[0]) : '')
  const ready = shownName.trim() && folders.length > 0

  return (
    <form
      className="mx-auto max-w-[64ch] space-y-6 px-6 py-8"
      onSubmit={(e) => {
        e.preventDefault()
        if (ready) create.mutate({ name: shownName.trim(), folders }, { onSuccess: (w) => onCreated(w.id) })
      }}
    >
      <header className="space-y-1">
        <h2 className="text-lg font-semibold">New workspace</h2>
        <p className="text-xs text-ink-3">Group the folders of one product, like its web app and its mobile app. Agents work across all of them.</p>
      </header>

      <label className="block space-y-2">
        <span className="text-2xs font-medium tracking-wide text-ink-3 uppercase">Name</span>
        <input
          autoFocus
          value={shownName}
          onChange={(e) => setName(e.target.value)}
          placeholder="Zeta"
          maxLength={80}
          className="squircle h-9 w-full rounded-md bg-paper-2 px-3 text-sm outline-none placeholder:text-ink-3 focus:ring-1 focus:ring-ink-3/40"
        />
      </label>

      <section className="space-y-2">
        <h3 className="text-2xs font-medium tracking-wide text-ink-3 uppercase">Folders</h3>
        <FoldersField value={folders} onChange={setFolders} />
        <p className="text-2xs text-ink-3">Claude reads them once you create the workspace and writes its CLAUDE.md, which every agent here starts from.</p>
      </section>

      {create.isError && <p className="text-2xs text-error">{apiError(create.error)}</p>}
      <div className="flex items-center gap-2">
        <button type="submit" disabled={!ready || create.isPending} className={cn(actionButton, 'bg-ink text-paper hover:bg-ink/90')}>
          {create.isPending ? 'Creating…' : 'Create workspace'}
        </button>
        <button type="button" onClick={onCancel} className={actionButton}>
          Cancel
        </button>
      </div>
    </form>
  )
}
