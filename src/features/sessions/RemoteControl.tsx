import { AnimatePresence, motion } from 'motion/react'
import { useMemo, useState } from 'react'
import { encode } from 'uqr'
import IconCheck from '~icons/solar/check-circle-bold'
import IconCopy from '~icons/solar/copy-bold-duotone'
import IconFailed from '~icons/solar/danger-triangle-bold-duotone'
import IconDisconnect from '~icons/solar/link-broken-bold-duotone'
import IconRetry from '~icons/solar/restart-bold-duotone'
import IconPhone from '~icons/solar/smartphone-bold-duotone'
import IconOpen from '~icons/solar/square-arrow-right-up-bold-duotone'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { api } from '@/lib/api'
import { cn } from '@/lib/utils'

const ease = [0.23, 1, 0.32, 1] as const

function reason(err: unknown) {
  if (!(err instanceof Error)) return 'Remote Control did not start.'
  return err.message.replace(/^\d{3}\s+/, '').replace(/^\{"error":"(.*)"\}$/, '$1')
}

/**
 * The chat header's Remote Control button (Claude sessions only). Off, one
 * press turns it on: the server resumes the session's run if needed and asks
 * the CLI for a claude.ai link, then the popover opens on the QR. On, the
 * button opens that popover, with the link and Disconnect.
 */
export function RemoteControl({ sessionId, name, url, disabled }: { sessionId: string; name?: string; url?: string; disabled?: string }) {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState<'on' | 'off'>()
  const [error, setError] = useState<string>()

  async function toggle(enabled: boolean) {
    setBusy(enabled ? 'on' : 'off')
    setError(undefined)
    try {
      await api('/api/sessions/remote', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ sessionId, enabled, name }),
      })
      // On: the popover opens on the QR, the step that comes next. Off: it closes.
      setOpen(enabled)
    } catch (err) {
      setError(reason(err))
      setOpen(true)
    } finally {
      setBusy(undefined)
    }
  }

  const on = !!url
  const label = disabled ?? (busy === 'on' ? 'Starting Remote Control…' : on ? 'Remote Control is on' : 'Continue on your phone')

  return (
    // The popover only exists with something to show: the link, or why it failed.
    <Popover open={open && (on || !!error)} onOpenChange={(v) => {
        setOpen(v)
        if (!v) setError(undefined)
      }}
    >
      <Tooltip>
        <TooltipTrigger asChild>
          <PopoverTrigger asChild>
            <button
              type="button"
              aria-label={label}
              aria-busy={!!busy}
              aria-disabled={!!disabled || !!busy}
              onClick={(e) => {
                // Off: the press turns it on, and the popover follows once there is a link.
                if (on || error) return
                e.preventDefault()
                if (!disabled && !busy) void toggle(true)
              }}
              className={cn(
                'pressable relative grid size-7 shrink-0 place-items-center rounded-md transition-colors duration-150',
                on ? 'text-running hover:bg-running/10' : 'text-ink-3 hover:bg-paper-2 hover:text-ink',
                'data-[state=open]:bg-paper-2',
                disabled && 'opacity-40 hover:bg-transparent hover:text-ink-3',
              )}
            >
              <IconPhone className={cn('size-4', busy === 'on' && 'motion-safe:animate-pulse')} />
              <AnimatePresence initial={false}>
                {on && (
                  <motion.span
                    key="on"
                    aria-hidden
                    initial={{ opacity: 0, transform: 'scale(0.5)' }}
                    animate={{ opacity: 1, transform: 'scale(1)' }}
                    exit={{ opacity: 0, transform: 'scale(0.5)', transition: { duration: 0.12 } }}
                    transition={{ duration: 0.2, ease }}
                    className="absolute top-1 right-1 size-1.5 rounded-full bg-running ring-2 ring-paper"
                  />
                )}
              </AnimatePresence>
            </button>
          </PopoverTrigger>
        </TooltipTrigger>
        <TooltipContent side="bottom">{label}</TooltipContent>
      </Tooltip>

      <PopoverContent align="end" sideOffset={8} className="squircle w-68 rounded-lg border-hairline bg-paper p-0 shadow-none">
        {error && !on ? (
          <div className="space-y-3 p-3">
            <div className="flex items-start gap-2.5">
              <IconFailed className="mt-px size-4 shrink-0 text-error" />
              <div className="min-w-0 space-y-0.5">
                <p className="text-xs font-semibold">Remote Control did not start</p>
                <p className="text-2xs break-words text-ink-2">{error}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => toggle(true)}
              disabled={!!busy}
              className="squircle pressable flex h-7 w-full items-center justify-center gap-1.5 rounded-md bg-ink text-2xs font-medium text-paper disabled:opacity-50"
            >
              <IconRetry className={cn('size-3.5', busy && 'motion-safe:animate-spin')} />
              {busy ? 'Trying…' : 'Try again'}
            </button>
          </div>
        ) : (
          url && <Connected url={url} busy={busy === 'off'} onDisconnect={() => toggle(false)} />
        )}
      </PopoverContent>
    </Popover>
  )
}

function Connected({ url, busy, onDisconnect }: { url: string; busy: boolean; onDisconnect: () => void }) {
  const [copied, setCopied] = useState(false)
  const shown = url.replace(/^https?:\/\//, '')

  return (
    <div>
      <div className="flex items-center gap-2 px-3 pt-3">
        <IconPhone className="size-4 shrink-0 text-running" />
        <p className="flex-1 text-xs font-semibold">Remote Control</p>
        <span className="flex items-center gap-1.5 text-2xs text-ink-2">
          <span className="size-1.5 rounded-full bg-running" aria-hidden />
          Connected
        </span>
      </div>
      <p className="px-3 pt-1 text-2xs text-ink-3">Scan with your phone to continue in the Claude app or claude.ai.</p>

      <QrCode value={url} className="mx-3 mt-3" />

      <div className="mx-3 mt-2 flex h-7 items-center gap-0.5 rounded-md bg-paper-2 pr-0.5 pl-2">
        <span className="min-w-0 flex-1 truncate font-mono text-2xs text-ink-2">
          {shown}
        </span>
        <button
          type="button"
          aria-label={copied ? 'Copied' : 'Copy link'}
          onClick={() => {
            void navigator.clipboard.writeText(url).then(() => {
              setCopied(true)
              setTimeout(() => setCopied(false), 1200)
            })
          }}
          className="pressable grid size-6 shrink-0 place-items-center rounded-sm text-ink-3 transition-colors duration-150 hover:bg-paper-3 hover:text-ink"
        >
          <AnimatePresence mode="popLayout" initial={false}>
            <motion.span
              key={copied ? 'done' : 'copy'}
              initial={{ opacity: 0, filter: 'blur(2px)', transform: 'scale(0.8)' }}
              animate={{ opacity: 1, filter: 'blur(0px)', transform: 'scale(1)' }}
              exit={{ opacity: 0, filter: 'blur(2px)', transform: 'scale(0.8)' }}
              transition={{ duration: 0.15, ease }}
              className="grid"
            >
              {copied ? <IconCheck className="size-3.5 text-running" /> : <IconCopy className="size-3.5" />}
            </motion.span>
          </AnimatePresence>
        </button>
        <a
          href={url}
          target="_blank"
          rel="noreferrer"
          aria-label="Open in a new tab"
          className="pressable grid size-6 shrink-0 place-items-center rounded-sm text-ink-3 transition-colors duration-150 hover:bg-paper-3 hover:text-ink"
        >
          <IconOpen className="size-3.5" />
        </a>
      </div>

      <div className="mt-3 flex items-center gap-2 border-t border-hairline px-1.5 py-1.5">
        <button
          type="button"
          onClick={onDisconnect}
          disabled={busy}
          className="pressable flex h-7 items-center gap-1.5 rounded-md px-1.5 text-2xs font-medium text-error transition-colors duration-150 hover:bg-error/10 disabled:opacity-50"
        >
          <IconDisconnect className="size-3.5" />
          {busy ? 'Disconnecting…' : 'Disconnect'}
        </button>
        <span className="ml-auto pr-1.5 text-2xs text-ink-3">The session stays here.</span>
      </div>
    </div>
  )
}

/**
 * A QR code drawn as SVG: rounded modules and finder rings in fixed ink on a
 * fixed light tile, in both themes, since phone cameras read dark-on-light best.
 */
function QrCode({ value, className }: { value: string; className?: string }) {
  const qr = useMemo(() => encode(value, { ecc: 'M', border: 0 }), [value])
  const n = qr.size
  const finders: [number, number][] = [
    [0, 0],
    [n - 7, 0],
    [0, n - 7],
  ]
  const inFinder = (x: number, y: number) => finders.some(([fx, fy]) => x >= fx && x < fx + 7 && y >= fy && y < fy + 7)

  return (
    <div className={cn('squircle rounded-md bg-[oklch(0.985_0.004_70)] p-3 ring-1 ring-hairline', className)}>
      <svg viewBox={`0 0 ${n} ${n}`} role="img" aria-label="QR code for the Remote Control link" className="block aspect-square w-full text-[oklch(0.2_0.006_70)]">
        <g fill="currentColor">
          {qr.data.flatMap((row, y) =>
            row.map((dark, x) => (dark && !inFinder(x, y) ? <rect key={`${x}-${y}`} x={x + 0.06} y={y + 0.06} width={0.88} height={0.88} rx={0.3} /> : null)),
          )}
          {finders.map(([x, y]) => (
            <g key={`${x}-${y}`}>
              <rect x={x + 0.5} y={y + 0.5} width={6} height={6} rx={1.8} fill="none" stroke="currentColor" strokeWidth={1} />
              <rect x={x + 2} y={y + 2} width={3} height={3} rx={0.9} />
            </g>
          ))}
        </g>
      </svg>
    </div>
  )
}
