import { useRef, useState } from 'react'
import IconInbox from '~icons/solar/inbox-bold-duotone'
import IconGallery from '~icons/solar/gallery-add-bold-duotone'
import IconSort from '~icons/solar/magic-stick-3-bold-duotone'
import IconRetry from '~icons/solar/restart-bold-duotone'
import { EmptyState } from '@/components/EmptyState'
import { actionButton } from '@/components/HoldButton'
import { Switch } from '@/components/ui/switch'
import { toAttachments } from '@/features/sessions/composer/attachments'
import { api, apiError } from '@/lib/api'
import { timeAgo } from '@/lib/format'
import type { Attached } from '@/lib/ws'
import { cn } from '@/lib/utils'
import { send, useCall, type InboxMessage, type Item, type WorkspaceDetail } from '../model'
import { WhatsAppCard } from './WhatsAppCard'

/** Images a test message may carry, as the server allows. */
const MAX_IMAGES = 4

/** What became of a message, in words. */
function outcome(m: InboxMessage, items: Item[]) {
  if (m.state === 'pending') return 'Waiting for the next pass'
  if (m.state === 'processing') return 'Sorting…'
  if (m.state === 'error') return 'Not sorted'
  const title = items.find((i) => i.id === m.itemId)?.title
  const of = title ? `: ${title}` : ''
  return { task: `Task${of}`, duplicate: `Joined a task${of}`, note: `Note${of}`, followup: `Asks you${of}`, ignored: 'Ignored' }[m.outcome ?? 'ignored']
}

/** A message as typed into the test field: who sent it, the text, and up to four images. */
function TestMessage({ workspaceId }: { workspaceId: string }) {
  const [text, setText] = useState('')
  const [sender, setSender] = useState('')
  const [images, setImages] = useState<Attached[]>([])
  const [problem, setProblem] = useState<string>()
  const file = useRef<HTMLInputElement>(null)
  const post = useCall((body: Record<string, unknown>) => api(`/api/workspaces/${workspaceId}/inbox`, send('POST', body)))

  async function attach(files: File[]) {
    const { added, problem: p } = await toAttachments(files, images, false)
    const room = added.slice(0, MAX_IMAGES - images.length)
    setImages([...images, ...room])
    setProblem(p ?? (room.length < added.length ? `Up to ${MAX_IMAGES} images per message.` : undefined))
  }
  const submit = () => {
    if ((!text.trim() && !images.length) || post.isPending) return
    post.mutate(
      { text: text.trim(), sender: sender.trim() || undefined, images: images.map((i) => ({ mediaType: i.mediaType, data: i.data })) },
      {
        onSuccess: () => {
          setText('')
          setImages([])
          setProblem(undefined)
        },
      },
    )
  }

  return (
    <section className="space-y-1.5">
      <h3 className="text-2xs font-medium tracking-wide text-ink-3 uppercase">Send a test message</h3>
      <div className="squircle space-y-1 rounded-md bg-paper-2 p-1 ring-ink-3/0 transition-[box-shadow] duration-150 focus-within:ring-1 focus-within:ring-ink-3/40">
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          onPaste={(e) => {
            const files = [...e.clipboardData.files]
            if (files.length) {
              e.preventDefault()
              void attach(files)
            }
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) submit()
          }}
          placeholder="Type what a customer would send, or paste a screenshot"
          aria-label="Test message"
          className="field-sizing-content max-h-40 min-h-14 w-full resize-none bg-transparent px-2 py-1.5 text-xs outline-none placeholder:text-ink-3"
        />
        {images.length > 0 && (
          <div className="flex gap-1.5 px-2">
            {images.map((img) => (
              <button
                key={img.id}
                type="button"
                aria-label={`Remove ${img.name}`}
                onClick={() => setImages(images.filter((i) => i.id !== img.id))}
                className="squircle pressable size-12 overflow-hidden rounded-md ring-1 ring-hairline"
              >
                <img src={img.url} alt="" className="size-full object-cover" />
              </button>
            ))}
          </div>
        )}
        <div className="flex items-center gap-1">
          <input
            value={sender}
            onChange={(e) => setSender(e.target.value)}
            placeholder="From (Test)"
            aria-label="Sender"
            maxLength={80}
            className="h-7 w-32 rounded-md bg-transparent px-2 text-2xs outline-none placeholder:text-ink-3 focus:bg-paper"
          />
          <input ref={file} type="file" accept="image/png,image/jpeg,image/gif,image/webp" multiple hidden onChange={(e) => void attach([...(e.target.files ?? [])])} />
          <button
            type="button"
            onClick={() => file.current?.click()}
            disabled={images.length >= MAX_IMAGES}
            aria-label="Attach images"
            className="squircle pressable grid size-7 place-items-center rounded-md text-ink-3 transition-colors duration-150 hover:bg-paper-3 hover:text-ink disabled:opacity-50"
          >
            <IconGallery className="size-4" />
          </button>
          <button type="button" onClick={submit} disabled={(!text.trim() && !images.length) || post.isPending} className={cn(actionButton, 'ml-auto h-7 bg-ink text-paper hover:bg-ink/90')}>
            {post.isPending ? 'Sending…' : 'Send'}
          </button>
        </div>
      </div>
      {(problem || post.isError) && <p className="text-2xs text-error">{problem ?? apiError(post.error)}</p>}
    </section>
  )
}

/**
 * The inbox: WhatsApp and the test field feed it, a pass sorts its messages
 * in batches a minute after they arrive (or at once with Sort now), and the
 * list shows what each became.
 */
export function InboxPanel({ workspace }: { workspace: WorkspaceDetail }) {
  const process = useCall(() => api(`/api/workspaces/${workspace.id}/inbox/process`, send('POST')))
  const retry = useCall(() => api(`/api/workspaces/${workspace.id}/inbox/retry`, send('POST')))
  const autoRun = useCall((on: boolean) => api(`/api/workspaces/${workspace.id}`, send('PATCH', { autoRun: on })))
  const pending = workspace.inbox.filter((m) => m.state === 'pending').length
  const failed = workspace.inbox.filter((m) => m.state === 'error').length

  return (
    <div className="space-y-5">
      <WhatsAppCard workspace={workspace} />

      <label className="flex items-start gap-3">
        <span className="flex-1 space-y-0.5">
          <span className="block text-xs font-medium">Start agent tasks on their own</span>
          <span className="block text-2xs text-ink-3">
            Off, a task the inbox gives an agent waits for your Run. Messages come from other people, so read a few before turning this on.
          </span>
        </span>
        <Switch checked={workspace.autoRun} onCheckedChange={(on) => autoRun.mutate(on)} aria-label="Start inbox tasks on their own" />
      </label>

      <TestMessage workspaceId={workspace.id} />

      <section className="space-y-1.5">
        <h3 className="flex items-center gap-2 text-2xs font-medium tracking-wide text-ink-3 uppercase">
          Messages
          <span className="ml-auto flex items-center gap-1 normal-case tracking-normal">
            {failed > 0 && (
              <button type="button" className={cn(actionButton, 'h-7')} disabled={retry.isPending} onClick={() => retry.mutate()}>
                <IconRetry className="size-3.5" />
                Retry {failed}
              </button>
            )}
            {pending > 0 && (
              <button type="button" className={cn(actionButton, 'h-7')} disabled={process.isPending} onClick={() => process.mutate()}>
                <IconSort className="size-3.5" />
                Sort {pending} now
              </button>
            )}
          </span>
        </h3>
        {workspace.inbox.length === 0 ? (
          <EmptyState icon={IconInbox} hue={200} title="Inbox is empty" className="py-8">
            Messages from linked WhatsApp groups and test messages show here with what they became.
          </EmptyState>
        ) : (
          <ul className="space-y-0.5">
            {workspace.inbox.map((m) => (
              <li key={m.id} className="flex gap-2.5 rounded-md px-2 py-1.5 hover:bg-paper-2">
                <div className="min-w-0 flex-1 space-y-1">
                  <p className="flex items-baseline gap-2 text-2xs text-ink-3">
                    <span className="font-medium text-ink-2">{m.sender}</span>
                    {m.chatName && <span className="truncate">{m.chatName}</span>}
                    <span className="ml-auto shrink-0">{timeAgo(m.receivedAt)}</span>
                  </p>
                  {m.text && (
                    <p title={m.text} className="line-clamp-4 text-xs break-words whitespace-pre-wrap">
                      {m.text}
                    </p>
                  )}
                  {m.images.length > 0 && (
                    <div className="flex gap-1.5">
                      {m.images.map((f) => (
                        <a key={f} href={`/api/inbox/image/${f}`} target="_blank" rel="noreferrer" className="squircle block size-14 overflow-hidden rounded-md ring-1 ring-hairline">
                          <img src={`/api/inbox/image/${f}`} alt={`Image from ${m.sender}`} loading="lazy" className="size-full object-cover" />
                        </a>
                      ))}
                    </div>
                  )}
                  <p className={cn('truncate text-2xs', m.state === 'error' ? 'text-error' : 'text-ink-3')}>{outcome(m, workspace.items)}</p>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
      {(process.isError || retry.isError || autoRun.isError) && <p className="text-2xs text-error">{apiError(process.error) ?? apiError(retry.error) ?? apiError(autoRun.error)}</p>}
    </div>
  )
}
