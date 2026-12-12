import { useState } from 'react'
import IconBack from '~icons/solar/arrow-left-linear'
import { actionButton } from '@/components/HoldButton'
import { api, apiError } from '@/lib/api'
import { projectName } from '@/lib/format'
import { cn } from '@/lib/utils'
import { IconPicker } from '../IconPicker'
import { send, useCall, type Workspace } from '../model'
import { FoldersField } from './FoldersField'

const label = 'text-2xs font-medium tracking-wide text-ink-3 uppercase'
const field = 'squircle w-full rounded-md bg-paper-2 px-3 text-sm outline-none placeholder:text-ink-3 focus:ring-1 focus:ring-ink-3/40'

/**
 * Making a workspace: an icon, a name, one line on what it is, and up to three
 * folders. Its CLAUDE.md is written in the background once it exists, and an
 * empty description is filled from it.
 */
export function NewWorkspace({ onCreated, onCancel }: { onCreated: (id: string) => void; onCancel: () => void }) {
  const [icon, setIcon] = useState('layers')
  const [name, setName] = useState<string>()
  const [description, setDescription] = useState('')
  const [folders, setFolders] = useState<string[]>([])
  const create = useCall((body: Record<string, unknown>) => api<Workspace>('/api/workspaces', send('POST', body)))
  // Until it is typed, the name follows the first folder, so picking one folder is enough.
  const shownName = name ?? (folders[0] ? projectName(folders[0]) : '')
  const ready = !!shownName.trim() && folders.length > 0

  return (
    <div className="h-full overflow-y-auto">
      <form
        className="mx-auto max-w-[64ch] space-y-6 px-6 py-6 @max-md:px-4"
        onSubmit={(e) => {
          e.preventDefault()
          if (ready) create.mutate({ icon, name: shownName.trim(), description, folders }, { onSuccess: (w) => onCreated(w.id) })
        }}
      >
        <button type="button" onClick={onCancel} className="pressable -ml-1 inline-flex items-center gap-1.5 rounded-md px-1 py-0.5 text-xs text-ink-3 hover:text-ink">
          <IconBack className="size-3.5" />
          Workspaces
        </button>
        <header className="flex items-center gap-3">
          <IconPicker value={icon} onChange={setIcon} size="lg" />
          <div className="min-w-0 space-y-0.5">
            <h1 className="text-lg font-semibold">New workspace</h1>
            <p className="text-xs text-ink-3">Group the folders of one product. Its agents work across all of them.</p>
          </div>
        </header>

        <label className="block space-y-2">
          <span className={label}>Name</span>
          <input autoFocus value={shownName} onChange={(e) => setName(e.target.value)} placeholder="The product, e.g. Zeta" maxLength={80} className={cn(field, 'h-9')} />
        </label>

        <label className="block space-y-2">
          <span className={label}>Description</span>
          <input
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Optional. Left empty, it is taken from the CLAUDE.md."
            maxLength={240}
            className={cn(field, 'h-9')}
          />
        </label>

        <section className="space-y-2">
          <h2 className={label}>Folders</h2>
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
    </div>
  )
}
