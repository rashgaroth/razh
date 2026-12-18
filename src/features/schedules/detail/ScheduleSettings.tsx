import { useState, type ReactNode } from 'react'
import IconClose from '~icons/solar/close-circle-bold-duotone'
import { HoldButton } from '@/components/HoldButton'
import { Segmented } from '@/components/Segmented'
import { SheetClose, SheetDescription, SheetTitle } from '@/components/ui/sheet'
import { Switch } from '@/components/ui/switch'
import { EffortPicker, ModelPicker } from '@/features/sessions/new/ModelPicker'
import { MODES, modeHint, parseModel, type Mode } from '@/features/sessions/new/prefs'
import { useDraft } from '@/hooks/useDraft'
import { apiError } from '@/lib/api'
import { cn } from '@/lib/utils'
import { useRemoveSchedule, useUpdateSchedule, type Schedule, type SchedulePatch } from '../model'
import { FolderField } from './FolderField'
import { PromptField } from './PromptField'
import { RecurrenceEditor } from './RecurrenceEditor'

/** Plan mode waits for a plan approval nobody is there to give, so schedules offer the other three. */
const SCHEDULE_MODES = MODES.filter((m) => m.value !== 'plan')

function Field({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <section className="space-y-2.5">
      <h3 className="text-2xs font-medium tracking-wide text-ink-3 uppercase">{label}</h3>
      {children}
      {hint}
    </section>
  )
}

/**
 * A schedule's settings, in the sheet the chat's settings button opens. Every
 * change saves on its own, so there is no Save button; deleting sits at the foot.
 */
export function ScheduleSettings({ schedule: s, onRemoved }: { schedule: Schedule; onRemoved: () => void }) {
  const update = useUpdateSchedule()
  const remove = useRemoveSchedule()
  const [name, setName] = useDraft(s.name)
  const [failedField, setFailedField] = useState<keyof SchedulePatch>()

  const save = (patch: SchedulePatch) => {
    setFailedField(Object.keys(patch)[0] as keyof SchedulePatch)
    update.mutate({ id: s.id, patch })
  }
  const error = apiError(update.error)
  const errorOn = (field: keyof SchedulePatch) => (update.isError && failedField === field ? error : undefined)
  const errorLine = (field: keyof SchedulePatch) => errorOn(field) && <p className="text-2xs text-error">{errorOn(field)}</p>
  const modelValue = `claude:${s.model ?? 'default'}`
  const bypass = s.permissionMode === 'bypassPermissions'

  return (
    <>
      <header className="flex items-start gap-3 border-b border-hairline px-5 pt-4 pb-3.5">
        <div className="min-w-0 flex-1">
          <SheetTitle>Schedule settings</SheetTitle>
          <SheetDescription>Changes save as you make them.</SheetDescription>
        </div>
        <SheetClose
          aria-label="Close settings"
          className="squircle pressable grid size-7 shrink-0 place-items-center rounded-md text-ink-3 transition-colors duration-150 hover:bg-paper-2 hover:text-ink"
        >
          <IconClose className="size-4" />
        </SheetClose>
      </header>

      <div className="flex-1 space-y-7 overflow-y-auto px-5 py-5">
        <section className="space-y-3">
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            onBlur={() => name.trim() && name.trim() !== s.name && save({ name: name.trim() })}
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.currentTarget.blur()
              if (e.key === 'Escape') setName(s.name)
            }}
            aria-label="Name"
            className="w-full rounded-md bg-transparent px-1.5 py-1 -mx-1.5 text-lg font-semibold outline-none transition-colors duration-150 hover:bg-paper-2 focus:bg-paper-2"
          />
          {errorLine('name')}
          <label className="squircle flex items-center gap-3 rounded-lg bg-paper-2 px-3 py-2.5">
            <span className="min-w-0 flex-1">
              <span className="block text-xs font-medium">{s.enabled ? 'On' : 'Paused'}</span>
              <span className="block text-2xs text-ink-3">{s.enabled ? 'Runs at its next time.' : 'Skips its times until turned back on.'}</span>
            </span>
            <Switch checked={s.enabled} onCheckedChange={(enabled) => save({ enabled })} aria-label="Schedule on" />
          </label>
        </section>

        <Field label="When it runs">
          <RecurrenceEditor cron={s.cron} next={s.next} error={errorOn('cron')} onChange={(cron) => save({ cron })} />
        </Field>

        <Field label="What it does" hint={<p className="text-2xs text-ink-3">Each run starts a new chat with this prompt. It does not see earlier runs.</p>}>
          <PromptField value={s.prompt} error={errorOn('prompt')} onSave={(next) => save({ prompt: next })} />
          {errorLine('prompt')}
        </Field>

        <Field label="Where it runs">
          <FolderField value={s.cwd} onChange={(cwd) => save({ cwd })} />
          {errorLine('cwd')}
          <div className="flex flex-wrap items-center gap-2">
            <ModelPicker only="claude" value={modelValue} onChange={(v) => save({ model: parseModel(v).model ?? null })} />
            <EffortPicker model={modelValue} value={s.effort ?? ''} onChange={(effort) => save({ effort: effort || null })} />
          </div>
        </Field>

        <Field
          label="What it may do"
          hint={
            <p className={cn('text-2xs', bypass ? 'text-error' : 'text-ink-3')}>
              {bypass
                ? 'Runs every tool without asking, with nobody watching.'
                : `${modeHint(s.permissionMode as Mode, 'claude')}. A run that asks waits for you and sends a notification.`}
            </p>
          }
        >
          <Segmented label="Permission mode" value={s.permissionMode as Mode} options={SCHEDULE_MODES} onChange={(permissionMode) => save({ permissionMode })} />
        </Field>
      </div>

      <footer className="flex items-center gap-3 border-t border-hairline px-5 py-3">
        <p className="min-w-0 flex-1 text-2xs text-ink-3">Its past runs stay, and move to Sessions.</p>
        <HoldButton label="Hold to delete" busyLabel="Deleting…" busy={remove.isPending} onConfirm={() => remove.mutate(s.id, { onSuccess: onRemoved })} />
      </footer>
      {remove.isError && <p className="px-5 pb-3 text-2xs text-error">{apiError(remove.error)}</p>}
    </>
  )
}
