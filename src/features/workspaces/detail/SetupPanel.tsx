import { useState } from 'react'
import IconMagic from '~icons/solar/magic-stick-3-bold-duotone'
import IconPen from '~icons/solar/pen-bold-duotone'
import { actionButton, HoldButton } from '@/components/HoldButton'
import { Markdown } from '@/features/sessions/blocks/Markdown'
import { api, apiError } from '@/lib/api'
import { cn } from '@/lib/utils'
import { send, useCall, type WorkspaceDetail } from '../model'
import { FoldersField } from './FoldersField'

/** The workspace CLAUDE.md: read as formatted text, edited as plain text, or written again by Claude from the folders. */
function Guide({ workspace: w }: { workspace: WorkspaceDetail }) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState('')
  const regenerate = useCall(() => api(`/api/workspaces/${w.id}/guide`, send('POST')))
  const save = useCall((text: string) => api(`/api/workspaces/${w.id}/guide`, send('PUT', { text })))
  const generating = w.guideState === 'generating'

  return (
    <section className="space-y-2">
      <h3 className="flex items-center gap-2 text-2xs font-medium tracking-wide text-ink-3 uppercase">
        CLAUDE.md
        <span className="ml-auto flex items-center gap-1 normal-case tracking-normal">
          {!editing && w.guide && (
            <button
              type="button"
              className={cn(actionButton, 'h-7')}
              disabled={generating}
              onClick={() => {
                setDraft(w.guide)
                setEditing(true)
              }}
            >
              <IconPen className="size-3.5" />
              Edit
            </button>
          )}
          <button type="button" className={cn(actionButton, 'h-7')} disabled={generating || regenerate.isPending} onClick={() => regenerate.mutate()}>
            <IconMagic className="size-3.5" />
            {generating ? 'Writing…' : w.guide ? 'Write again' : 'Write it'}
          </button>
        </span>
      </h3>
      {generating && (
        <p className="flex items-center gap-2 text-2xs text-ink-2">
          <span className="size-1.5 rounded-full bg-running motion-safe:animate-[breathe_2.4s_var(--ease-in-out)_infinite]" aria-hidden />
          Claude is reading the folders and writing it. This takes a minute or two.
        </p>
      )}
      {w.guideState === 'error' && <p className="text-2xs text-error">Could not write it: {w.guideError}</p>}
      {editing ? (
        <div className="space-y-1.5">
          <textarea
            autoFocus
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') setEditing(false)
              if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) save.mutate(draft, { onSuccess: () => setEditing(false) })
            }}
            aria-label="CLAUDE.md"
            className="squircle field-sizing-content max-h-[70vh] min-h-48 w-full resize-none rounded-md bg-paper-2 px-3 py-2.5 font-mono text-2xs leading-relaxed outline-none focus:ring-1 focus:ring-ink-3/40"
          />
          <div className="flex items-center gap-1.5">
            <button type="button" className={cn(actionButton, 'bg-ink text-paper hover:bg-ink/90')} disabled={save.isPending} onClick={() => save.mutate(draft, { onSuccess: () => setEditing(false) })}>
              {save.isPending ? 'Saving…' : 'Save'}
            </button>
            <button type="button" className={actionButton} onClick={() => setEditing(false)}>
              Cancel
            </button>
            <span className="ml-auto text-2xs text-ink-3">⌘Enter saves</span>
          </div>
        </div>
      ) : w.guide ? (
        <div className="squircle max-h-[60vh] overflow-y-auto rounded-md bg-paper-2 px-3 py-2.5">
          <Markdown text={w.guide} human className="text-xs leading-relaxed [&_h1]:text-base [&_h2]:text-sm [&_h3]:text-xs" />
        </div>
      ) : (
        !generating && <p className="text-2xs text-ink-3">None yet. Agents start from it, so write it before giving them tasks.</p>
      )}
      <p className="font-mono text-2xs text-ink-3">{w.dir}/CLAUDE.md</p>
      {(regenerate.isError || save.isError) && <p className="text-2xs text-error">{apiError(regenerate.error) ?? apiError(save.error)}</p>}
    </section>
  )
}

/** The workspace's folders, its CLAUDE.md, and removing it. */
export function SetupPanel({ workspace: w, onRemoved }: { workspace: WorkspaceDetail; onRemoved: () => void }) {
  const patch = useCall((p: Record<string, unknown>) => api(`/api/workspaces/${w.id}`, send('PATCH', p)))
  const remove = useCall(() => api(`/api/workspaces/${w.id}`, send('DELETE')))
  return (
    <div className="space-y-6">
      <section className="space-y-2">
        <h3 className="text-2xs font-medium tracking-wide text-ink-3 uppercase">Folders</h3>
        <FoldersField value={w.folders} onChange={(folders) => patch.mutate({ folders })} />
        <p className="text-2xs text-ink-3">Changing them writes the CLAUDE.md again, and agents lose folders that are no longer here.</p>
        {patch.isError && <p className="text-2xs text-error">{apiError(patch.error)}</p>}
      </section>
      <Guide workspace={w} />
      <section className="flex items-center gap-3 border-t border-hairline pt-4">
        <p className="flex-1 text-2xs text-ink-3">Removing the workspace stops its agents and deletes its tasks, notes, agents and inbox. The project folders are not touched.</p>
        <HoldButton label="Hold to remove" busyLabel="Removing…" busy={remove.isPending} onConfirm={() => remove.mutate(undefined, { onSuccess: onRemoved })} />
      </section>
      {remove.isError && <p className="text-2xs text-error">{apiError(remove.error)}</p>}
    </div>
  )
}
