import { useQuery } from '@tanstack/react-query'
import IconWhatsApp from '~icons/simple-icons/whatsapp'
import IconLink from '~icons/solar/link-bold-duotone'
import IconUnlink from '~icons/solar/link-broken-bold-duotone'
import { actionButton, HoldButton } from '@/components/HoldButton'
import { QrCode } from '@/components/QrCode'
import { Switch } from '@/components/ui/switch'
import { api, apiError } from '@/lib/api'
import { cn } from '@/lib/utils'
import { send, useCall, useWhatsApp, type Group, type Workspace, type WhatsAppStatus } from '../model'

/** The link's state in words. */
function linkState(wa?: WhatsAppStatus) {
  if (!wa) return 'Checking…'
  if (wa.state === 'open') return `Linked${wa.me ? ` as ${wa.me}` : ''}`
  if (wa.state === 'qr') return 'Waiting for the scan'
  if (wa.state === 'connecting') return 'Connecting…'
  return 'Not linked'
}

/**
 * The inbox's connections: the WhatsApp link (one QR scan for every
 * workspace), and the groups whose messages land in this workspace. Other
 * chats are never read, and nothing is ever sent.
 */
export function Connections({ workspace }: { workspace: Workspace }) {
  const status = useWhatsApp()
  const wa = status.data
  const linked = wa?.state === 'open'
  const groups = useQuery({ queryKey: ['whatsapp-groups'], queryFn: () => api<Group[]>('/api/whatsapp/groups'), enabled: linked })
  const connect = useCall(() => api('/api/whatsapp/connect', send('POST')))
  const logout = useCall(() => api('/api/whatsapp/logout', send('POST')))
  const listen = useCall((ids: string[]) => api(`/api/workspaces/${workspace.id}`, send('PATCH', { groups: ids })))
  // The pick shows at once; the workspace refetch catches up.
  const on = listen.variables && !listen.isError ? listen.variables : workspace.groups
  const toggle = (id: string) => listen.mutate(on.includes(id) ? on.filter((g) => g !== id) : [...on, id])
  const error = wa?.error ?? apiError(connect.error) ?? apiError(logout.error) ?? apiError(listen.error)
  const sorted = [...(groups.data ?? [])].sort((a, b) => a.name.localeCompare(b.name))

  return (
    <div className="mx-auto max-w-[64ch] space-y-8 px-6 py-6 @max-md:px-4">
      <section className="space-y-3">
        <div className="flex items-center gap-3">
          <span aria-hidden className="squircle grid size-9 shrink-0 place-items-center rounded-md bg-paper-2 text-ink-2">
            <IconWhatsApp className="size-4" />
          </span>
          <div className="min-w-0 flex-1">
            <h3 className="text-xs font-medium">WhatsApp</h3>
            <p className="flex items-center gap-1.5 text-2xs text-ink-3">
              <span aria-hidden className={cn('size-1.5 rounded-full', linked ? 'bg-running' : wa?.state === 'off' ? 'bg-ink-3/50' : 'bg-waiting')} />
              {linkState(wa)}
            </p>
          </div>
          {wa?.state === 'off' && (
            <button
              type="button"
              className={cn(actionButton, 'bg-ink text-paper hover:bg-ink/90')}
              disabled={connect.isPending}
              onClick={() => connect.mutate()}
            >
              <IconLink className="size-3.5" />
              {connect.isPending ? 'Starting…' : 'Link WhatsApp'}
            </button>
          )}
          {(linked || wa?.state === 'qr') && (
            <HoldButton label="Hold to unlink" busyLabel="Unlinking…" icon={IconUnlink} busy={logout.isPending} onConfirm={() => logout.mutate()} />
          )}
        </div>

        {wa?.state === 'qr' && wa.qr && (
          <div className="squircle flex flex-wrap items-start gap-5 rounded-lg bg-paper-2 p-4">
            <QrCode value={wa.qr} label="QR code to link WhatsApp" className="w-44 shrink-0" />
            <ol className="min-w-0 flex-1 list-decimal space-y-1.5 pt-1 pl-4 text-xs text-ink-2">
              <li>Open WhatsApp on your phone.</li>
              <li>Settings, Linked devices, Link a device.</li>
              <li>Scan this code. It refreshes every 20 seconds or so.</li>
            </ol>
          </div>
        )}
        {error && <p className="text-2xs text-error">{error}</p>}
      </section>

      <section className="space-y-2">
        <div className="flex items-baseline gap-2">
          <h3 className="text-2xs font-medium tracking-wide text-ink-3 uppercase">Groups</h3>
          {linked && groups.data && (
            <span className="text-2xs text-ink-3 tabular">
              {on.filter((id) => groups.data.some((g) => g.id === id)).length} of {groups.data.length} heard here
            </span>
          )}
        </div>
        <p className="max-w-[56ch] text-2xs text-ink-3">
          Messages from the groups switched on land in this inbox, are sorted into tasks and notes, and show under Messages. Other chats are never read.
        </p>
        {!linked ? (
          <p className="squircle rounded-md bg-paper-2 px-3 py-2.5 text-2xs text-ink-2">
            {workspace.groups.length
              ? `Listens to ${workspace.groups.length} group${workspace.groups.length > 1 ? 's' : ''} once WhatsApp is linked again.`
              : 'Link WhatsApp to pick the groups this workspace listens to.'}
          </p>
        ) : groups.isPending ? (
          <p className="text-2xs text-ink-3">Reading your groups…</p>
        ) : groups.isError ? (
          <p className="text-2xs text-error">{apiError(groups.error)}</p>
        ) : sorted.length === 0 ? (
          <p className="text-2xs text-ink-3">This number is in no groups.</p>
        ) : (
          <ul className="squircle divide-y divide-hairline overflow-hidden rounded-lg ring-1 ring-hairline ring-inset">
            {sorted.map((g) => (
              <li key={g.id}>
                <label className="flex cursor-pointer items-center gap-3 px-3 py-2.5 transition-colors duration-150 hover:bg-paper-2">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-xs">{g.name}</span>
                    <span className="block text-2xs text-ink-3 tabular">{g.size} members</span>
                  </span>
                  <Switch checked={on.includes(g.id)} onCheckedChange={() => toggle(g.id)} aria-label={`Listen to ${g.name}`} />
                </label>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}
