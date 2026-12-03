import { motion } from 'motion/react'
import type { ReactNode } from 'react'
import IconError from '~icons/solar/danger-circle-bold-duotone'
import IconKey from '~icons/solar/key-minimalistic-bold-duotone'
import IconLink from '~icons/solar/link-round-bold-duotone'
import IconRefresh from '~icons/solar/refresh-bold-duotone'
import IconTools from '~icons/solar/code-square-bold-duotone'
import { ExternalLink } from '@/components/ExternalLink'
import { actionButton as button, HoldButton } from '@/components/HoldButton'
import { Box } from '@/features/sessions/support/Box'
import { projectName } from '@/lib/format'
import { cn } from '@/lib/utils'
import { errorText, impactText, useUninstallPlugin, type PluginImpact } from './actions'
import { REMOVABLE, STATUS, shortName, type McpServer } from './model'

export type McpActionName = 'reconnect' | 'enable' | 'disable' | 'remove' | 'remove-everywhere'

const SCOPE_LABEL: Record<string, string> = {
  user: 'User scope, every project',
  local: 'Local scope, only this folder',
  project: 'Project scope, from .mcp.json',
  claudeai: 'claude.ai connector',
  codex: 'Codex, ~/.codex/config.toml',
}

/** "User · local in web-app, api-server · .mcp.json in docs-site". */
function placesText(places: NonNullable<McpServer['places']>) {
  const names = (scope: string) => places.filter((p) => p.scope === scope).map((p) => projectName(p.cwd))
  const local = names('local')
  const shared = names('project')
  return [
    places.some((p) => p.scope === 'user') && 'User',
    local.length > 0 && `local in ${local.join(', ')}`,
    shared.length > 0 && `.mcp.json in ${shared.join(', ')}`,
  ]
    .filter(Boolean)
    .join(' · ')
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex gap-3 px-3 py-1.5 text-xs">
      <span className="w-16 shrink-0 text-ink-3">{label}</span>
      <span className="min-w-0 flex-1 break-words">{children}</span>
    </div>
  )
}

/**
 * One server: what it is, whether it works, what it offers, and the actions
 * this app can take on it. Unavailable actions say why instead of hiding.
 */
export function McpDetail({
  server: s,
  cwd,
  busy,
  error,
  impact,
  onAction,
}: {
  server: McpServer
  /** What uninstalling this server's plugin also takes. */
  impact?: PluginImpact
  /** The picked project; undefined while showing every project. */
  cwd?: string
  busy?: McpActionName
  error?: string
  onAction: (a: McpActionName) => void
}) {
  const status = STATUS[s.status]
  const claude = s.provider === 'claude'
  const removable = s.provider === 'codex' || REMOVABLE.includes(s.scope)
  const disabled = s.status === 'disabled'
  const tools = s.tools.length
  const chip = disabled && cwd ? `Disabled in ${projectName(cwd)}` : s.status === 'connected' && tools ? `${status.label} · ${tools} tools` : status.label
  const command = [s.config.command, ...(s.config.args ?? [])].filter(Boolean).join(' ')
  const places = s.places ?? []
  const many = places.length > 1
  const shared = places.some((p) => p.scope === 'project')
  const uninstall = useUninstallPlugin(cwd)

  return (
    <div className="mx-auto max-w-[80ch] space-y-3 px-6 py-5">
      <header className="space-y-1.5">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-lg font-semibold">{shortName(s)}</h2>
          <span
            className={cn(
              'rounded-full px-2 py-0.5 text-2xs font-medium',
              s.status === 'connected' ? 'bg-running/15' : s.status === 'failed' ? 'bg-error/15' : s.status === 'disabled' ? 'bg-paper-2 text-ink-3' : 'bg-waiting/15',
            )}
          >
            {chip}
          </span>
        </div>
        <p className="text-2xs text-ink-3">
          {s.plugin ? `From the ${s.plugin} plugin` : (SCOPE_LABEL[s.scope] ?? s.scope)}
          {s.version ? ` · v${s.version}` : ''}
          {s.name !== shortName(s) ? <span className="font-mono"> · {s.name}</span> : null}
        </p>
      </header>

      <div className="flex flex-wrap items-center gap-2">
        {claude && (
          <button type="button" className={button} disabled={!!busy || disabled} onClick={() => onAction('reconnect')}>
            <motion.span
              className="grid"
              animate={busy === 'reconnect' ? { rotate: 360 } : { rotate: 0 }}
              transition={busy === 'reconnect' ? { repeat: Infinity, duration: 0.8, ease: 'linear' } : { duration: 0 }}
            >
              <IconRefresh className="size-3.5" />
            </motion.span>
            Re-connect
          </button>
        )}
        {claude && cwd && (
          <button type="button" className={button} disabled={!!busy} onClick={() => onAction(disabled ? 'enable' : 'disable')}>
            {busy === 'enable' || busy === 'disable' ? 'Saving…' : disabled ? `Enable in ${projectName(cwd)}` : `Disable in ${projectName(cwd)}`}
          </button>
        )}
        {removable && (
          <HoldButton
            label={many ? 'Hold to remove here' : 'Hold to remove'}
            busyLabel="Removing…"
            busy={busy === 'remove'}
            disabled={!!busy}
            onConfirm={() => onAction('remove')}
          />
        )}
        {claude && many && (
          <HoldButton
            label="Hold to remove everywhere"
            busyLabel="Removing everywhere…"
            busy={busy === 'remove-everywhere'}
            disabled={!!busy}
            onConfirm={() => onAction('remove-everywhere')}
          />
        )}
        {s.plugin && (
          <HoldButton
            label={`Hold to uninstall ${s.plugin}`}
            busyLabel="Uninstalling…"
            busy={uninstall.isPending}
            disabled={!!busy}
            onConfirm={() => uninstall.mutate(s.plugin!)}
          />
        )}
      </div>
      <div className="space-y-0.5 text-2xs text-ink-3">
        {claude && !cwd && <p>Pick a project to disable it there; Claude disables servers per project, like /mcp.</p>}
        {many && (
          <p>
            Set in {places.length} places: {placesText(places)}.{shared && ' A .mcp.json lives in the repo, so removing it there changes it for everyone who clones it.'}
          </p>
        )}
        {s.plugin && <p>Plugin servers leave with their plugin. Uninstalling {s.plugin} removes {impact ? impactText(impact) : 'everything it brings'}.</p>}
        {s.scope === 'claudeai' && (
          <p>
            A claude.ai connector, managed on{' '}
            <ExternalLink href="https://claude.ai/settings/connectors" className="text-link underline-offset-2 hover:underline">
              claude.ai
            </ExternalLink>
            .
          </p>
        )}
        {!claude && <p>Codex dials its servers when a thread starts; edit ~/.codex/config.toml to change one.</p>}
        {(error || uninstall.error) && <p className="text-error">{error ?? errorText(uninstall.error)}</p>}
      </div>

      {s.error && (
        <Box icon={IconError} title="Error">
          <p className="px-3 py-2 font-mono text-2xs break-words whitespace-pre-wrap text-ink-2">{s.error}</p>
        </Box>
      )}

      <Box icon={IconLink} title="Connection" meta={s.config.type}>
        <div className="py-1">
          {s.config.url && <Row label="URL">{<span className="font-mono text-2xs">{s.config.url}</span>}</Row>}
          {command && <Row label="Runs">{<span className="font-mono text-2xs">{command}</span>}</Row>}
          {(s.config.envKeys.length > 0 || s.config.headerKeys.length > 0) && (
            <Row label="Secrets">
              <span className="flex flex-wrap gap-1">
                {[...s.config.envKeys, ...s.config.headerKeys].map((k) => (
                  <span key={k} className="inline-flex items-center gap-1 rounded-sm bg-paper-2 px-1.5 py-0.5 font-mono text-2xs text-ink-2">
                    <IconKey className="size-3 text-ink-3" aria-hidden />
                    {k} <span aria-label="value hidden">•••</span>
                  </span>
                ))}
              </span>
            </Row>
          )}
          {!s.config.url && !command && <p className="px-3 py-1.5 text-2xs text-ink-3">No connection details reported.</p>}
        </div>
      </Box>

      {claude && (
        <Box icon={IconTools} title="Tools" meta={tools ? String(tools) : undefined}>
          {tools === 0 ? (
            <p className="px-3 py-2 text-2xs text-ink-3">
              {s.status === 'connected' ? 'This server offers no tools.' : 'Tools show once the server connects.'}
            </p>
          ) : (
            <ul className="divide-y divide-hairline">
              {s.tools.map((t) => (
                <li key={t.name} className="px-3 py-2">
                  <p className="flex items-center gap-2">
                    <span className="font-mono text-2xs font-medium">{t.name}</span>
                    {t.readOnly && <span className="text-2xs text-ink-3">read-only</span>}
                    {t.destructive && <span className="text-2xs text-error">destructive</span>}
                  </p>
                  {t.description && <p className="mt-0.5 line-clamp-2 text-2xs text-ink-3">{t.description}</p>}
                </li>
              ))}
            </ul>
          )}
        </Box>
      )}
    </div>
  )
}
