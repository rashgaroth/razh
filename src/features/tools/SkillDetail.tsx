import { useQuery } from '@tanstack/react-query'
import IconOpen from '~icons/solar/square-top-down-bold-duotone'
import { HoldButton } from '@/components/HoldButton'
import { Markdown } from '@/features/sessions/blocks/Markdown'
import { api } from '@/lib/api'
import { shortPath } from '@/lib/format'
import { errorText, impactText, useRemoveSkill, useUninstallPlugin, type PluginImpact } from './actions'
import type { Skill } from './model'

const SOURCE: Record<Skill['source'], string> = {
  project: "This project's .claude/skills",
  user: 'User skill, ~/.claude/skills',
  plugin: 'Plugin',
  codex: 'Codex skill, ~/.codex/skills',
}

/** A skill as its author wrote it: frontmatter as quiet rows, then the SKILL.md body. */
export function SkillDetail({
  skill: s,
  cwd,
  impact,
}: {
  skill: Skill
  /** The picked project; undefined while showing every project. */
  cwd?: string
  /** What uninstalling this skill's plugin also takes. */
  impact?: PluginImpact
}) {
  const remove = useRemoveSkill()
  const uninstall = useUninstallPlugin(cwd)
  const busy = remove.isPending || uninstall.isPending
  const failed = errorText(remove.error) ?? errorText(uninstall.error)
  const file = useQuery({
    queryKey: ['skill-file', s.path],
    queryFn: () => api<{ text: string }>(`/api/skills/file?path=${encodeURIComponent(s.path)}`),
    staleTime: 60_000,
  })
  const body = file.data?.text.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, '')

  return (
    <div className="mx-auto max-w-[80ch] space-y-3 px-6 py-5">
      <header className="space-y-1.5">
        <h2 className="font-mono text-lg font-semibold">/{s.name}</h2>
        <p className="flex items-center gap-1.5 text-2xs text-ink-3">
          <span className="shrink-0">{s.source === 'plugin' ? `From the ${s.plugin} plugin` : SOURCE[s.source]}</span>
          <span aria-hidden>·</span>
          <span className="min-w-0 truncate font-mono">{shortPath(s.path)}</span>
          <button
            type="button"
            onClick={() => void api('/api/skills/reveal', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ path: s.path }) })}
            className="pressable inline-flex shrink-0 items-center gap-1 rounded-sm px-1 text-ink-3 transition-colors duration-150 hover:text-ink"
          >
            <IconOpen className="size-3" aria-hidden />
            Reveal
          </button>
        </p>
      </header>

      <div className="space-y-1.5">
        {s.plugin ? (
          <HoldButton
            label={`Hold to uninstall ${s.plugin}`}
            busyLabel="Uninstalling…"
            busy={uninstall.isPending}
            disabled={busy}
            onConfirm={() => uninstall.mutate(s.plugin!)}
          />
        ) : (
          <HoldButton
            label={s.linked ? 'Hold to remove link' : 'Hold to remove'}
            busyLabel="Removing…"
            busy={remove.isPending}
            disabled={busy}
            onConfirm={() => remove.mutate(s.path)}
          />
        )}
        <p className="text-2xs text-ink-3">
          {s.plugin
            ? `Plugin skills leave with their plugin. Uninstalling ${s.plugin} removes ${impact ? impactText(impact) : 'everything it brings'}.`
            : s.linked
              ? 'This folder is a link into a shared skills folder. Removing drops the link only; the shared copy stays for other agents.'
              : `Moves the folder to the Trash.${s.source === 'project' ? ' It lives in the repo, so the removal shows up in git.' : ''}`}
        </p>
        {failed && <p className="text-2xs text-error">{failed}</p>}
      </div>

      {s.description && <p className="text-xs text-ink-2">{s.description}</p>}

      {(s.argumentHint || s.allowedTools?.length || s.userInvocable !== undefined) && (
        <dl className="squircle space-y-1 rounded-lg bg-paper-2 px-3 py-2 text-2xs">
          {s.argumentHint && (
            <div className="flex gap-3">
              <dt className="w-24 shrink-0 text-ink-3">Arguments</dt>
              <dd className="font-mono">{s.argumentHint}</dd>
            </div>
          )}
          {!!s.allowedTools?.length && (
            <div className="flex gap-3">
              <dt className="w-24 shrink-0 text-ink-3">Allowed tools</dt>
              <dd className="font-mono break-words">{s.allowedTools.join(', ')}</dd>
            </div>
          )}
          {s.userInvocable !== undefined && (
            <div className="flex gap-3">
              <dt className="w-24 shrink-0 text-ink-3">Slash command</dt>
              <dd>{s.userInvocable ? `Yes, type /${s.name}` : 'No, Claude loads it on its own'}</dd>
            </div>
          )}
        </dl>
      )}

      <div className="border-t border-hairline pt-3">
        {file.isPending && <p className="text-2xs text-ink-3">Reading SKILL.md…</p>}
        {file.isError && <p className="text-2xs text-error">Could not read this skill. {file.error.message}</p>}
        {body !== undefined && <Markdown text={body} />}
      </div>
    </div>
  )
}
