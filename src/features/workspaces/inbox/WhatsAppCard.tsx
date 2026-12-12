import { useQuery } from '@tanstack/react-query'
import IconWhatsApp from '~icons/simple-icons/whatsapp'
import IconLink from '~icons/solar/link-bold-duotone'
import IconUnlink from '~icons/solar/link-broken-bold-duotone'
import { actionButton, HoldButton } from '@/components/HoldButton'
import { QrCode } from '@/components/QrCode'
import { api, apiError } from '@/lib/api'
import { cn } from '@/lib/utils'
import { send, useCall, useWhatsApp, type Group, type Workspace } from '../model'

/**
 * WhatsApp for this workspace: link RAZH to Dwi's number with a QR scan
 * (one link for every workspace), then pick the groups whose messages land in
 * this workspace's inbox. Other chats are never read.
 */
export function WhatsAppCard({ workspace }: { workspace: Workspace }) {
  const status = useWhatsApp()
  const wa = status.data
  const groups = useQuery({ queryKey: ['whatsapp-groups'], queryFn: () => api<Group[]>('/api/whatsapp/groups'), enabled: wa?.state === 'open' })
  const connect = useCall(() => api('/api/whatsapp/connect', send('POST')))
  const logout = useCall(() => api('/api/whatsapp/logout', send('POST')))
  const listen = useCall((ids: string[]) => api(`/api/workspaces/${workspace.id}`, send('PATCH', { groups: ids })))
  const toggle = (id: string) => listen.mutate(workspace.groups.includes(id) ? workspace.groups.filter((g) => g !== id) : [...workspace.groups, id])
  const error = wa?.error ?? apiError(connect.error) ?? apiError(logout.error) ?? apiError(listen.error)

  return (
    <section className="squircle space-y-3 rounded-lg p-3 ring-1 ring-hairline ring-inset">
      <header className="flex items-center gap-2">
        <IconWhatsApp className="size-4 text-ink-2" aria-hidden />
        <h3 className="text-xs font-medium">WhatsApp</h3>
        <span className="text-2xs text-ink-3">
          {!wa
            ? ''
            : wa.state === 'open'
              ? `Linked${wa.me ? ` as ${wa.me}` : ''}`
              : wa.state === 'qr'
                ? 'Waiting for the scan'
                : wa.state === 'connecting'
                  ? 'Connecting…'
                  : 'Not linked'}
        </span>
        <span className="ml-auto">
          {wa?.state === 'off' && (
            <button type="button" className={actionButton} disabled={connect.isPending} onClick={() => connect.mutate()}>
              <IconLink className="size-3.5" />
              Link WhatsApp
            </button>
          )}
          {(wa?.state === 'open' || wa?.state === 'qr') && <HoldButton label="Hold to unlink" busyLabel="Unlinking…" icon={IconUnlink} busy={logout.isPending} onConfirm={() => logout.mutate()} />}
        </span>
      </header>

      {wa?.state === 'qr' && wa.qr && (
        <div className="flex items-start gap-4">
          <QrCode value={wa.qr} label="QR code to link WhatsApp" className="w-44 shrink-0" />
          <ol className="list-decimal space-y-1 pt-1 pl-4 text-2xs text-ink-2">
            <li>Open WhatsApp on your phone.</li>
            <li>Settings, Linked devices, Link a device.</li>
            <li>Scan this code. It refreshes every 20 seconds or so.</li>
            <li className="text-ink-3">RAZH only reads the groups you pick below and never sends a message.</li>
          </ol>
        </div>
      )}

      {wa?.state === 'open' && (
        <div className="space-y-1.5">
          <h4 className="text-2xs font-medium tracking-wide text-ink-3 uppercase">Groups this workspace listens to</h4>
          {groups.isPending && <p className="text-2xs text-ink-3">Reading your groups…</p>}
          {groups.isError && <p className="text-2xs text-error">{apiError(groups.error)}</p>}
          {groups.data?.length === 0 && <p className="text-2xs text-ink-3">This number is in no groups.</p>}
          <div className="flex flex-wrap gap-1">
            {groups.data?.map((g) => {
              const on = workspace.groups.includes(g.id)
              return (
                <button
                  key={g.id}
                  type="button"
                  aria-pressed={on}
                  onClick={() => toggle(g.id)}
                  className={cn(
                    'squircle pressable inline-flex h-7 max-w-full items-center gap-1.5 rounded-md px-2.5 text-2xs transition-colors duration-150',
                    on ? 'bg-ink text-paper' : 'bg-paper text-ink-2 ring-1 ring-hairline ring-inset hover:bg-paper-3',
                  )}
                >
                  <span className="truncate">{g.name}</span>
                  <span className={cn('tabular', on ? 'text-paper/60' : 'text-ink-3')}>{g.size}</span>
                </button>
              )
            })}
          </div>
        </div>
      )}
      {wa?.state !== 'open' && workspace.groups.length > 0 && (
        <p className="text-2xs text-ink-3">Listens to {workspace.groups.length} group{workspace.groups.length > 1 ? 's' : ''} once WhatsApp is linked again.</p>
      )}
      {error && <p className="text-2xs text-error">{error}</p>}
    </section>
  )
}
