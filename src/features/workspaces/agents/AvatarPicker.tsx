import { useRef, useState } from 'react'
import IconUpload from '~icons/solar/gallery-add-linear'
import IconTrash from '~icons/solar/trash-bin-minimalistic-linear'
import { actionButton } from '@/components/HoldButton'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { api, apiError } from '@/lib/api'
import { cn } from '@/lib/utils'
import { send, useCall, type Agent } from '../model'
import { AgentAvatar } from './AgentAvatar'
import { squarePicture } from './picture'

/** Emoji to pick from: people at work, creatures and objects that read well small. */
const EMOJI = '🧑‍💻 👩‍💻 👨‍💻 🧑‍🔧 🧑‍🎨 🧑‍🔬 🕵️ 🥷 🤖 👾 🦊 🐱 🐶 🦉 🐙 🐝 🦄 🐼 🐸 🦁 🐧 🐢 🦖 🐳 🚀 ⚡ 🔥 🌱 🌙 ⭐ 🎯 🧠 🛠️ 🔍 📝 📣 🎨 🧪 📦 💬'.split(' ')

const COLUMNS = 8

/**
 * The agent's picture as a button that opens a picker: an emoji grid (arrow
 * keys move between them), an upload that is cropped square in the browser,
 * and a way back to the initial. The new picture shows at once.
 */
export function AvatarPicker({ agent, size = 'lg' }: { agent: Agent; size?: 'sm' | 'md' | 'lg' }) {
  const [open, setOpen] = useState(false)
  const file = useRef<HTMLInputElement>(null)
  const patch = useCall((avatar: string) => api(`/api/agents/${agent.id}`, send('PATCH', { avatar })))
  const upload = useCall((picture: { mediaType: string; data: string }) => api(`/api/agents/${agent.id}/avatar`, send('PUT', picture)))
  const [reading, setReading] = useState<string>()
  // Shown until the workspace refetches: the emoji just picked, or the cleared picture.
  const shown = patch.isPending && patch.variables !== undefined ? { ...agent, avatar: patch.variables } : agent
  const error = reading ?? (patch.isError ? apiError(patch.error) : upload.isError ? apiError(upload.error) : undefined)

  const pick = (avatar: string) => {
    if (avatar !== agent.avatar) patch.mutate(avatar)
    setOpen(false)
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={`${agent.name}'s picture. Change`}
          className="squircle pressable shrink-0 rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ink-3/50 data-[state=open]:ring-2 data-[state=open]:ring-ink-3/40"
        >
          <AgentAvatar agent={shown} size={size} className={upload.isPending ? 'opacity-50' : undefined} />
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        sideOffset={6}
        className="squircle w-auto origin-(--radix-popover-content-transform-origin) space-y-2 rounded-lg border-hairline bg-paper p-2 shadow-none"
        onOpenAutoFocus={(e) => {
          e.preventDefault()
          const grid = (e.currentTarget as HTMLElement).querySelectorAll<HTMLButtonElement>('[role="radio"]')
          ;([...grid].find((b) => b.getAttribute('aria-checked') === 'true') ?? grid[0])?.focus()
        }}
      >
        <div
          role="radiogroup"
          aria-label="Emoji"
          className="grid grid-cols-8 gap-0.5"
          onKeyDown={(e) => {
            const step = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: COLUMNS, ArrowUp: -COLUMNS }[e.key]
            if (!step) return
            e.preventDefault()
            const buttons = [...e.currentTarget.querySelectorAll<HTMLButtonElement>('button')]
            const at = buttons.indexOf(document.activeElement as HTMLButtonElement)
            buttons[(at + step + buttons.length) % buttons.length]?.focus()
          }}
        >
          {EMOJI.map((emoji, i) => {
            const on = emoji === agent.avatar
            return (
              <button
                key={emoji}
                type="button"
                role="radio"
                aria-checked={on}
                aria-label={emoji}
                tabIndex={on || (i === 0 && !EMOJI.includes(agent.avatar)) ? 0 : -1}
                onClick={() => pick(emoji)}
                className={cn(
                  'squircle pressable grid size-8 place-items-center rounded-md text-lg leading-none outline-none transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-ink-3/50',
                  on ? 'bg-paper-3' : 'hover:bg-paper-2',
                )}
              >
                {emoji}
              </button>
            )
          })}
        </div>
        <div className="flex items-center gap-1.5 border-t border-hairline pt-2">
          <button type="button" className={actionButton} disabled={upload.isPending} onClick={() => file.current?.click()}>
            <IconUpload className="size-3.5" aria-hidden />
            {upload.isPending ? 'Uploading…' : 'Upload photo'}
          </button>
          {agent.avatar && (
            <button type="button" className={cn(actionButton, 'bg-transparent text-ink-2')} onClick={() => pick('')}>
              <IconTrash className="size-3.5" aria-hidden />
              Remove
            </button>
          )}
          <input
            ref={file}
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif"
            className="hidden"
            onChange={async (e) => {
              const picked = e.target.files?.[0]
              e.target.value = ''
              if (!picked) return
              setReading(undefined)
              try {
                upload.mutate(await squarePicture(picked), { onSuccess: () => setOpen(false) })
              } catch {
                setReading('This file could not be read as a picture.')
              }
            }}
          />
        </div>
        {error && <p className="max-w-64 px-1 text-2xs text-error">{error}</p>}
      </PopoverContent>
    </Popover>
  )
}
