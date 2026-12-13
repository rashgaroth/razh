import type { ReactNode } from 'react'
import { HoldButton } from '@/components/HoldButton'
import { Switch } from '@/components/ui/switch'
import { useDraft } from '@/hooks/useDraft'
import { api, apiError } from '@/lib/api'
import { compact, projectName } from '@/lib/format'
import { cn } from '@/lib/utils'
import { AGENT_TOOLS, send, useCall, type Agent, type AgentTool } from '../model'
import { AvatarPicker } from './AvatarPicker'

/** What each tool lets an agent do, for the line under the toggles. */
const TOOL_HINT: Record<AgentTool, string> = {
  Read: 'read files',
  Grep: 'search code',
  Glob: 'find files',
  Edit: 'change files',
  Write: 'create files',
  Bash: 'run commands (git, tests, gh)',
  WebSearch: 'search the web',
  WebFetch: 'read web pages',
}

const BUDGETS = [200_000, 500_000, 1_000_000, 2_000_000, 5_000_000, 10_000_000]
const MODELS = [
  { value: '', label: 'Default' },
  { value: 'haiku', label: 'Haiku' },
  { value: 'sonnet', label: 'Sonnet' },
  { value: 'opus', label: 'Opus' },
]

function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: ReactNode }) {
  return (
    <section className="space-y-1.5">
      <h4 className="text-2xs font-medium tracking-wide text-ink-3 uppercase">{label}</h4>
      {children}
      {hint && <p className="text-2xs text-ink-3">{hint}</p>}
    </section>
  )
}

/** A toggle chip: a pressed button, never a checkbox. */
function Chip({ on, onClick, children, mono }: { on: boolean; onClick: () => void; children: ReactNode; mono?: boolean }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={cn(
        'squircle pressable inline-flex h-7 items-center rounded-md px-2.5 text-2xs transition-colors duration-150',
        mono && 'font-mono',
        on ? 'bg-ink text-paper' : 'bg-paper text-ink-2 ring-1 ring-hairline ring-inset hover:bg-paper-3',
      )}
    >
      {children}
    </button>
  )
}

const toggle = <T,>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v])

/** One agent, edited in place: every change saves on its own. */
export function AgentEditor({ agent: a, folders }: { agent: Agent; folders: string[] }) {
  const [name, setName] = useDraft(a.name)
  const [role, setRole] = useDraft(a.role)
  const [prompt, setPrompt] = useDraft(a.prompt)
  const save = useCall((patch: Record<string, unknown>) => api<Agent>(`/api/agents/${a.id}`, send('PATCH', patch)))
  const remove = useCall(() => api(`/api/agents/${a.id}`, send('DELETE')))
  const writes = a.tools.includes('Edit') || a.tools.includes('Write')
  const used = Math.min(1, a.usedToday / a.dailyTokens)

  return (
    <div className="space-y-4 px-2.5 pt-1 pb-3">
      <div className="flex items-end gap-4">
        <AvatarPicker agent={a} size="md" />
        <div className="flex-1">
          <Field label="Name">
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              onBlur={() => name.trim() && name.trim() !== a.name && save.mutate({ name: name.trim() })}
              onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
              aria-label="Agent name"
              maxLength={60}
              className="squircle h-8 w-full rounded-md bg-paper px-2.5 text-xs outline-none focus:ring-1 focus:ring-ink-3/40"
            />
          </Field>
        </div>
        <label className="flex h-8 shrink-0 items-center gap-2 text-xs text-ink-2">
          {a.enabled ? 'On' : 'Off'}
          <Switch checked={a.enabled} onCheckedChange={(enabled) => save.mutate({ enabled })} aria-label="Agent on" />
        </label>
      </div>

      <Field label="Role">
        <input
          value={role}
          onChange={(e) => setRole(e.target.value)}
          onBlur={() => role !== a.role && save.mutate({ role })}
          onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
          placeholder="What this agent is for, in one line"
          maxLength={200}
          className="squircle h-8 w-full rounded-md bg-paper px-2.5 text-xs outline-none placeholder:text-ink-3 focus:ring-1 focus:ring-ink-3/40"
        />
      </Field>

      <Field label="Prompt" hint="Added to every run of this agent, after the workspace CLAUDE.md.">
        <textarea
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          onBlur={() => prompt !== a.prompt && save.mutate({ prompt })}
          aria-label="Prompt"
          className="squircle field-sizing-content max-h-[40vh] min-h-24 w-full resize-none rounded-md bg-paper px-2.5 py-2 text-xs leading-relaxed outline-none focus:ring-1 focus:ring-ink-3/40"
        />
      </Field>

      <Field label="Tools" hint={a.tools.length ? `May ${a.tools.map((t) => TOOL_HINT[t]).join(', ')}.` : 'No tools: it can only answer from the task text.'}>
        <div className="flex flex-wrap gap-1">
          {AGENT_TOOLS.map((t) => (
            <Chip key={t} on={a.tools.includes(t)} onClick={() => save.mutate({ tools: toggle(a.tools, t) })}>
              {t}
            </Chip>
          ))}
        </div>
      </Field>

      <Field
        label="May change"
        hint={writes ? 'It reads every folder of the workspace and changes only these, on its own branch.' : 'Without Edit or Write it changes no files; folders matter for its Bash commands only.'}
      >
        <div className="flex flex-wrap gap-1">
          {folders.map((f) => (
            <Chip key={f} mono on={a.folders.includes(f)} onClick={() => save.mutate({ folders: toggle(a.folders, f) })}>
              {projectName(f)}
            </Chip>
          ))}
        </div>
      </Field>

      <div className="grid grid-cols-2 gap-4">
        <Field label="Model">
          <div className="flex flex-wrap gap-1">
            {MODELS.map((m) => (
              <Chip key={m.value} on={(a.model ?? '') === m.value} onClick={() => save.mutate({ model: m.value || null })}>
                {m.label}
              </Chip>
            ))}
          </div>
        </Field>
        <Field label="Daily budget" hint={`${compact(a.usedToday)} of ${compact(a.dailyTokens)} tokens used today`}>
          <div className="flex flex-wrap gap-1">
            {BUDGETS.map((b) => (
              <Chip key={b} on={a.dailyTokens === b} onClick={() => save.mutate({ dailyTokens: b })}>
                {compact(b)}
              </Chip>
            ))}
          </div>
          <div className="h-1 overflow-hidden rounded-full bg-paper-3" role="meter" aria-valuemin={0} aria-valuemax={a.dailyTokens} aria-valuenow={a.usedToday} aria-label="Tokens used today">
            <div className={cn('h-full origin-left rounded-full', used >= 1 ? 'bg-error' : used >= 0.8 ? 'bg-waiting' : 'bg-ink-3')} style={{ transform: `scaleX(${used})` }} />
          </div>
        </Field>
      </div>

      <div className="flex items-center gap-2">
        {(save.isError || remove.isError) && <p className="text-2xs text-error">{apiError(save.error) ?? apiError(remove.error)}</p>}
        <span className="ml-auto">
          <HoldButton label="Hold to remove" busyLabel="Removing…" busy={remove.isPending} onConfirm={() => remove.mutate()} />
        </span>
      </div>
    </div>
  )
}
