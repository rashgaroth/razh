import { useState, type ReactNode } from 'react'
import IconPlay from '~icons/solar/play-bold'
import { actionButton, HoldButton } from '@/components/HoldButton'
import { Segmented } from '@/components/Segmented'
import { Switch } from '@/components/ui/switch'
import { EffortPicker, ModelPicker } from '@/features/sessions/new/ModelPicker'
import { MODES, modeHint, parseModel, type Mode } from '@/features/sessions/new/prefs'
import { cn } from '@/lib/utils'
import { BypassMark } from '../BypassMark'
import { useRemoveSchedule, useRunSchedule, useUpdateSchedule, type Schedule, type SchedulePatch } from '../model'
import { FolderPicker } from './FolderPicker'
import { RecurrenceEditor } from './RecurrenceEditor'
import { RunList } from './RunList'

/** Plan mode waits for a plan approval nobody is there to give, so schedules offer the other three. */
const SCHEDULE_MODES = MODES.filter((m) => m.value !== 'plan')

/** Server errors arrive as `400 {"error":"…"}`; the pane shows the message. */
function apiError(err: Error | null) {
  if (!err) return undefined
  const raw = err.message.replace(/^\d{3}\s+/, '')
  try {
    return (JSON.parse(raw) as { error?: string }).error ?? raw
  } catch {
    return raw
  }
}

function Field({ label, children, end }: { label: string; children: ReactNode; end?: ReactNode }) {
  return (
    <section className="space-y-2">
      <h3 className="flex items-center text-2xs font-medium tracking-wide text-ink-3 uppercase">
        {label}
        {end && <span className="ml-auto normal-case tracking-normal">{end}</span>}
      </h3>
      {children}
    </section>
  )
}

/** Text saved when it loses focus; Escape puts the saved value back. */
function useDraft(saved: string) {
  const [draft, setDraft] = useState(saved)
  const [from, setFrom] = useState(saved)
  if (from !== saved) {
    setFrom(saved)
    setDraft(saved)
  }
  return [draft, setDraft] as const
}

/** One schedule, edited in place: every change saves on its own, there is no Save button. */
export function ScheduleDetail({ schedule: s, openRun, onOpenRun, onRemoved }: { schedule: Schedule; openRun?: string; onOpenRun: (sessionId: string) => void; onRemoved: () => void }) {
  const update = useUpdateSchedule()
  const remove = useRemoveSchedule()
  const run = useRunSchedule()
  const [name, setName] = useDraft(s.name)
  const [prompt, setPrompt] = useDraft(s.prompt)
  const [failedField, setFailedField] = useState<keyof SchedulePatch>()

  const save = (patch: SchedulePatch) => {
    setFailedField(Object.keys(patch)[0] as keyof SchedulePatch)
    update.mutate({ id: s.id, patch })
  }
  const error = apiError(update.error)
  const errorOn = (field: keyof SchedulePatch) => (update.isError && failedField === field ? error : undefined)
  const modelValue = `claude:${s.model ?? 'default'}`

  return (
    <div className="mx-auto max-w-[72ch] space-y-6 px-6 py-5">
      <header className="space-y-3">
        <div className="flex items-center gap-3">
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            onBlur={() => name.trim() && name.trim() !== s.name && save({ name: name.trim() })}
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.currentTarget.blur()
              if (e.key === 'Escape') setName(s.name)
            }}
            aria-label="Name"
            className="min-w-0 flex-1 rounded-md bg-transparent text-lg font-semibold outline-none focus:bg-paper-2 focus:px-1.5"
          />
          <label className="flex shrink-0 items-center gap-2 text-xs text-ink-2">
            {s.enabled ? 'On' : 'Paused'}
            <Switch checked={s.enabled} onCheckedChange={(enabled) => save({ enabled })} aria-label="Schedule on" />
          </label>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            className={actionButton}
            disabled={run.isPending}
            onClick={() => run.mutate(s.id, { onSuccess: (r) => r.sessionId && onOpenRun(r.sessionId) })}
          >
            <IconPlay className="size-3.5" />
            {run.isPending ? 'Starting…' : 'Run now'}
          </button>
          <HoldButton label="Hold to delete" busyLabel="Deleting…" busy={remove.isPending} onConfirm={() => remove.mutate(s.id, { onSuccess: onRemoved })} />
          {s.permissionMode === 'bypassPermissions' && <BypassMark className="ml-auto" />}
        </div>
        {(run.isError || remove.isError) && <p className="text-2xs text-error">{apiError(run.error) ?? apiError(remove.error)}</p>}
      </header>

      <Field label="When">
        <RecurrenceEditor cron={s.cron} next={s.next} error={errorOn('cron')} onChange={(cron) => save({ cron })} />
        {!s.enabled && <p className="text-2xs text-ink-3">Paused. Turned back on, it waits for its next time.</p>}
      </Field>

      <Field label="Prompt">
        <textarea
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          onBlur={() => prompt.trim() && prompt.trim() !== s.prompt && save({ prompt: prompt.trim() })}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) e.currentTarget.blur()
            if (e.key === 'Escape') setPrompt(s.prompt)
          }}
          aria-label="Prompt"
          rows={3}
          className="squircle field-sizing-content min-h-20 w-full resize-none rounded-md bg-paper-2 px-3 py-2 text-xs leading-relaxed outline-none focus:ring-1 focus:ring-ink-3/40"
        />
        <p className="text-2xs text-ink-3">Each run starts a new session with this prompt. It cannot see earlier runs.</p>
        {errorOn('prompt') && <p className="text-2xs text-error">{errorOn('prompt')}</p>}
      </Field>

      <Field label="Runs in">
        <FolderPicker value={s.cwd} onChange={(cwd) => save({ cwd })} />
        {errorOn('cwd') && <p className="text-2xs text-error">{errorOn('cwd')}</p>}
        <div className="flex flex-wrap items-center gap-2">
          <ModelPicker only="claude" value={modelValue} onChange={(v) => save({ model: parseModel(v).model ?? null })} />
          <EffortPicker model={modelValue} value={s.effort ?? ''} onChange={(effort) => save({ effort: effort || null })} />
        </div>
      </Field>

      <Field label="Permissions">
        <Segmented label="Permission mode" value={s.permissionMode as Mode} options={SCHEDULE_MODES} onChange={(permissionMode) => save({ permissionMode })} />
        <p className={cn('text-2xs', s.permissionMode === 'bypassPermissions' ? 'text-error' : 'text-ink-3')}>
          {s.permissionMode === 'bypassPermissions'
            ? 'Runs everything without asking, with nobody watching.'
            : `${modeHint(s.permissionMode as Mode, 'claude')}. A run that asks waits for you and sends a notification.`}
        </p>
      </Field>

      <Field label="Runs" end={s.runs.length > 0 && <span className="text-2xs text-ink-3 tabular">{s.runs.length}</span>}>
        <RunList runs={s.runs} open={openRun} onOpen={onOpenRun} />
      </Field>
    </div>
  )
}
