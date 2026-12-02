import { motion } from 'motion/react'
import { useState } from 'react'
import IconDown from '~icons/solar/alt-arrow-down-bold-duotone'
import IconBolt from '~icons/solar/bolt-bold-duotone'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { ProviderIcon } from '@/features/sessions/ProviderIcon'
import type { Provider } from '@/lib/types'
import { cn } from '@/lib/utils'
import { useModelInfo, useModels, type ModelInfo } from './models'
import { parseModel } from './prefs'

/** The Claude CLI lists current aliases first, then pinned older versions. */
const isAlias = (m: ModelInfo) => !m.value.startsWith('claude-')

const content =
  'squircle min-w-64 rounded-lg border-hairline bg-paper p-1 shadow-none duration-150 ease-out data-[state=closed]:duration-100'

function Item({ m, provider }: { m: ModelInfo; provider: Provider }) {
  return (
    <DropdownMenuRadioItem value={`${provider}:${m.value}`} className="items-start rounded-md py-1.5 pr-2 pl-7 focus:bg-paper-2">
      <span className="flex flex-col">
        <span className="text-xs font-medium">{m.displayName}</span>
        {m.description && <span className="text-2xs text-ink-3">{m.description}</span>}
      </span>
    </DropdownMenuRadioItem>
  )
}

function Label({ provider, children }: { provider: Provider; children: string }) {
  return (
    <DropdownMenuLabel className="flex items-center gap-1.5 text-2xs font-medium tracking-wide text-ink-3 uppercase">
      <ProviderIcon provider={provider} className="size-3" />
      {children}
    </DropdownMenuLabel>
  )
}

const EFFORT_LABEL: Record<string, string> = { xhigh: 'Extra high' }
const effortLabel = (e: string) => EFFORT_LABEL[e] ?? e.charAt(0).toUpperCase() + e.slice(1)
/** A face per level, from barely trying to all in. Levels without one (Codex's minimal, none) show the bolt. */
const EFFORT_FACE: Record<string, string> = { low: '😵‍💫', medium: '😐', high: '😊', xhigh: '🗿', max: '💀' }

const trigger = 'squircle pressable flex h-9 items-center gap-2 rounded-lg bg-paper-2 pr-2.5 pl-3 text-xs hover:bg-paper-3'
/** The composer's toolbar size: quiet until hovered or open, like the other composer tools. */
const compactTrigger =
  'squircle pressable flex h-7 min-w-0 items-center gap-1.5 rounded-md pr-1.5 pl-2 text-2xs font-medium text-ink-2 outline-none transition-colors duration-150 hover:bg-paper-3 hover:text-ink focus-visible:ring-1 focus-visible:ring-ink-3/50 disabled:pointer-events-none disabled:opacity-40 data-[state=open]:bg-paper-3 data-[state=open]:text-ink'

function Chevron({ open, compact }: { open: boolean; compact?: boolean }) {
  return (
    <motion.span className="grid shrink-0" animate={{ rotate: open ? 180 : 0 }} transition={{ duration: 0.2, ease: [0.23, 1, 0.32, 1] }}>
      <IconDown className={cn('text-ink-3', compact ? 'size-3' : 'size-3.5')} />
    </motion.span>
  )
}

/** Where a picker's menu opens: below on the New session page, above in the composer's toolbar. */
const place = (compact?: boolean) => (compact ? ({ side: 'top', sideOffset: 8 } as const) : {})

/** Reasoning effort for the picked model; "" means the model's default. Hidden for models without effort levels. */
export function EffortPicker({
  model,
  value,
  onChange,
  compact,
  disabled,
}: {
  model: string
  value: string
  onChange: (v: string) => void
  compact?: boolean
  disabled?: boolean
}) {
  const [open, setOpen] = useState(false)
  const info = useModelInfo(model)
  const levels = info?.supportedEffortLevels ?? []
  if (levels.length === 0) return null
  const current = levels.includes(value) ? value : ''
  const fallback = info?.defaultEffort ? `Default (${effortLabel(info.defaultEffort).toLowerCase()})` : 'Default'

  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          disabled={disabled}
          className={compact ? compactTrigger : trigger}
          aria-label={`Effort: ${current ? effortLabel(current) : fallback}`}
        >
          {EFFORT_FACE[current] ? (
            <span aria-hidden className={cn('shrink-0 leading-none', compact ? 'text-xs' : 'text-sm')}>
              {EFFORT_FACE[current]}
            </span>
          ) : (
            <IconBolt className={cn('shrink-0', compact ? 'size-3.5 text-ink-3' : 'size-4')} />
          )}
          <span className="truncate font-medium">{current ? effortLabel(current) : 'Effort'}</span>
          <Chevron open={open} compact={compact} />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        {...place(compact)}
        onCloseAutoFocus={compact ? (e) => e.preventDefault() : undefined}
        className={cn(content, 'min-w-44')}
      >
        <DropdownMenuLabel className="text-2xs font-medium tracking-wide text-ink-3 uppercase">Reasoning effort</DropdownMenuLabel>
        <DropdownMenuRadioGroup value={current} onValueChange={onChange}>
          <DropdownMenuRadioItem value="" className="rounded-md py-1.5 pr-2 pl-7 text-xs focus:bg-paper-2">
            {fallback}
          </DropdownMenuRadioItem>
          {levels.map((l) => (
            <DropdownMenuRadioItem key={l} value={l} className="gap-3 rounded-md py-1.5 pr-2 pl-7 text-xs focus:bg-paper-2">
              <span className="flex-1">{effortLabel(l)}</span>
              {EFFORT_FACE[l] && (
                <span aria-hidden className="text-sm leading-none">
                  {EFFORT_FACE[l]}
                </span>
              )}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

export function ModelPicker({
  value,
  onChange,
  compact,
  only,
  disabled,
}: {
  value: string
  onChange: (v: string) => void
  /** The composer's toolbar size. */
  compact?: boolean
  /** List one provider's models only: a running session cannot switch providers. */
  only?: Provider
  disabled?: boolean
}) {
  const [open, setOpen] = useState(false)
  const { claude, codex } = useModels()

  const selected = parseModel(value)
  const pool = selected.provider === 'codex' ? codex.data : claude.data
  const current = pool?.find((m) => m.value === (selected.model ?? 'default'))
  const label =
    (compact && current?.value === 'default' ? 'Default' : current?.displayName) ??
    (selected.provider === 'codex' ? (selected.model ?? 'Codex default') : claude.isPending ? 'Loading models…' : 'Default')

  // Normalize the radio value so a bare saved value still shows as checked.
  const checked = `${selected.provider}:${selected.model ?? 'default'}`
  const latest = (claude.data ?? []).filter(isAlias)
  const older = (claude.data ?? []).filter((m) => !isAlias(m))

  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger asChild>
        <button type="button" disabled={disabled} className={compact ? compactTrigger : trigger} aria-label={`Model: ${label}`}>
          <ProviderIcon provider={selected.provider} className={cn('shrink-0', compact ? 'size-3.5' : 'size-4')} />
          <span className="truncate font-medium">{label}</span>
          <Chevron open={open} compact={compact} />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        {...place(compact)}
        onCloseAutoFocus={compact ? (e) => e.preventDefault() : undefined}
        className={cn(content, compact ? 'max-h-[60vh]' : 'max-h-[70vh]')}
      >
        <DropdownMenuRadioGroup value={checked} onValueChange={onChange}>
          {only !== 'codex' && (
            <>
              <Label provider="claude">Claude Code</Label>
              {latest.map((m) => (
                <Item key={m.value} m={m} provider="claude" />
              ))}
              {older.length > 0 && (
                <DropdownMenuSub>
                  <DropdownMenuSubTrigger className="rounded-md text-xs focus:bg-paper-2 data-[state=open]:bg-paper-2">
                    Older Claude versions
                  </DropdownMenuSubTrigger>
                  <DropdownMenuSubContent className={cn(content, 'max-h-80')}>
                    {older.map((m) => (
                      <Item key={m.value} m={m} provider="claude" />
                    ))}
                  </DropdownMenuSubContent>
                </DropdownMenuSub>
              )}

            </>
          )}
          {!only && <DropdownMenuSeparator className="bg-hairline" />}
          {only !== 'claude' && (
            <>
              <Label provider="codex">Codex</Label>
              {codex.isError && <p className="px-2 py-1.5 text-2xs text-ink-3">Codex is not available on this Mac.</p>}
              {codex.isPending && <p className="px-2 py-1.5 text-2xs text-ink-3">Loading models…</p>}
              {(codex.data ?? []).map((m) => (
                <Item key={m.value} m={m} provider="codex" />
              ))}
            </>
          )}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
