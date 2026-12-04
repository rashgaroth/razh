import { AnimatePresence, motion } from 'motion/react'
import { useState, type ComponentType } from 'react'
import IconNew from '~icons/solar/add-circle-bold-duotone'
import IconDown from '~icons/solar/alt-arrow-down-bold-duotone'
import IconPrev from '~icons/solar/alt-arrow-left-bold-duotone'
import IconNext from '~icons/solar/alt-arrow-right-bold-duotone'
import IconInto from '~icons/solar/arrow-right-linear'
import IconCheck from '~icons/solar/check-circle-bold'
import IconClosed from '~icons/solar/close-circle-bold-duotone'
import IconCopy from '~icons/solar/copy-bold-duotone'
import IconBranch from '~icons/solar/git-branch-bold-duotone'
import IconPlus from '~icons/solar/git-branch-plus-bold-duotone'
import IconMerged from '~icons/solar/git-merge-bold-duotone'
import IconOpen from '~icons/solar/git-pull-request-bold-duotone'
import IconVisit from '~icons/solar/square-top-down-bold-duotone'
import { EmptyState } from '@/components/EmptyState'
import { Segmented, type SegmentOption } from '@/components/Segmented'
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { timeAgo } from '@/lib/format'
import { PROVIDER_LABEL, type Provider } from '@/lib/types'
import { cn } from '@/lib/utils'
import { Problem } from './ActionsTab'
import { group, item } from './BranchPicker'
import { WRITER_KEY, WriteButton } from './ChangesTab'
import { gitError, useBranches, useCreatePull, usePullMessage, usePulls, type GitStatus, type Pull, type PullState } from './model'

const ease = [0.23, 1, 0.32, 1] as const

type Icon = ComponentType<{ className?: string }>

const STATES: SegmentOption<PullState>[] = [
  { value: 'open', label: 'Open', icon: IconOpen, iconClass: 'text-running' },
  { value: 'merged', label: 'Merged', icon: IconMerged, iconClass: 'text-mode-edit' },
  { value: 'closed', label: 'Closed', icon: IconClosed, iconClass: 'text-error' },
]

const GLYPH: Record<PullState, { icon: Icon; className: string; label: string }> = {
  open: { icon: IconOpen, className: 'text-running', label: 'Open' },
  merged: { icon: IconMerged, className: 'text-mode-edit', label: 'Merged' },
  closed: { icon: IconClosed, className: 'text-error', label: 'Closed' },
}

const EMPTY: Record<PullState, { icon: ComponentType<{ className?: string }>; hue: number; title: string }> = {
  open: { icon: IconOpen, hue: 155, title: 'No open pull requests' },
  merged: { icon: IconMerged, hue: 300, title: 'Nothing merged yet' },
  closed: { icon: IconClosed, hue: 25, title: 'No pull requests closed without merging' },
}

const iconButton =
  'pressable grid size-7 shrink-0 place-items-center rounded-md text-ink-3 transition-colors duration-150 hover:bg-paper-3 hover:text-ink disabled:opacity-40 disabled:hover:bg-transparent'

/** A small icon button whose name lives in a tooltip. */
function Tip({ label, children }: { label: string; children: React.ReactElement }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent side="bottom">{label}</TooltipContent>
    </Tooltip>
  )
}

/**
 * The repo's pull requests, ten a page, by state, through the user's own `gh`
 * login. The plus opens an inline form that branches (when asked), pushes and
 * opens a PR.
 */
export function PullsTab({ repo, status, provider }: { repo: string; status?: GitStatus; provider: Provider }) {
  const [state, setState] = useState<PullState>('open')
  const [page, setPage] = useState(1)
  const [composing, setComposing] = useState(false)
  const [created, setCreated] = useState<string>()
  const pulls = usePulls(repo, state, page)
  const data = pulls.data
  const pages = data?.pages ?? 0

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 items-center gap-2 px-3 pt-2 pb-1">
        <Segmented
          value={state}
          onChange={(v) => {
            setState(v)
            setPage(1)
          }}
          label="Pull request state"
          options={STATES}
        />
        <span className="flex-1" />
        <Tip label={composing ? 'Close the new pull request' : 'New pull request'}>
          <button
            type="button"
            onClick={() => {
              setComposing((v) => !v)
              setCreated(undefined)
            }}
            aria-expanded={composing}
            aria-label={composing ? 'Close the new pull request' : 'New pull request'}
            className={cn(iconButton, 'size-9 rounded-lg', composing && 'bg-paper-2 text-ink')}
          >
            <IconNew className={cn('size-4.5 transition-transform duration-200 ease-[cubic-bezier(0.23,1,0.32,1)]', composing && 'rotate-45')} />
          </button>
        </Tip>
      </div>

      <AnimatePresence initial={false}>
        {composing && status && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.22, ease }}
            className="shrink-0 overflow-hidden"
          >
            <NewPullForm
              repo={repo}
              status={status}
              provider={provider}
              defaultBase={data?.base ?? 'main'}
              onDone={(url) => {
                setComposing(false)
                setCreated(url)
                setState('open')
                setPage(1)
              }}
            />
          </motion.div>
        )}
      </AnimatePresence>

      {created && (
        <div role="status" className="squircle mx-3 mt-1 flex items-center gap-2 rounded-md bg-paper-2 py-1 pr-1 pl-2.5">
          <IconCheck className="size-3.5 shrink-0 text-running" />
          <span className="min-w-0 flex-1 truncate text-2xs text-ink-2">Opened #{created.split('/').pop()}. GitHub lists it here in a few seconds.</span>
          <LinkActions url={created} />
        </div>
      )}

      <div className={cn('flex min-h-0 flex-1 flex-col overflow-y-auto pt-1 pb-2 transition-opacity duration-150', pulls.isPlaceholderData && 'opacity-60')}>
        {pulls.isPending ? (
          <div className="mx-3 space-y-1 pt-1">
            {[0, 1, 2].map((i) => (
              <div key={i} className="squircle h-16 rounded-md bg-paper-2/60" />
            ))}
          </div>
        ) : pulls.isError ? (
          <Problem message={gitError(pulls.error) ?? ''} />
        ) : pulls.data.items.length === 0 ? (
          <EmptyState {...EMPTY[state]} />
        ) : (
          <ul className="space-y-0.5">
            {pulls.data.items.map((p) => (
              <PullRow key={p.number} pull={p} />
            ))}
          </ul>
        )}
      </div>

      {pages > 1 && (
        <nav aria-label="Pages" className="flex shrink-0 items-center justify-center gap-1 border-t border-hairline py-1.5">
          <Tip label="Previous page">
            <button type="button" disabled={page <= 1} onClick={() => setPage((p) => p - 1)} aria-label="Previous page" className={iconButton}>
              <IconPrev className="size-3.5" />
            </button>
          </Tip>
          <span className="min-w-12 text-center text-2xs text-ink-3 tabular" aria-live="polite">
            {page} / {pages}
          </span>
          <Tip label="Next page">
            <button type="button" disabled={page >= pages} onClick={() => setPage((p) => p + 1)} aria-label="Next page" className={iconButton}>
              <IconNext className="size-3.5" />
            </button>
          </Tip>
        </nav>
      )}
    </div>
  )
}

/** PR markdown as a few lines of plain text: no comments, images, tags or heading marks. */
function plain(body: string) {
  return body
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/<[^>]+>/g, '')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

function PullRow({ pull }: { pull: Pull }) {
  const g = pull.draft && pull.state === 'open' ? { ...GLYPH.open, className: 'text-ink-3', label: 'Draft' } : GLYPH[pull.state]
  const Glyph = g.icon
  const body = plain(pull.body)
  return (
    <li className="mx-2 flex items-start gap-2.5 py-1.5 pr-1 pl-2">
      <Glyph aria-label={g.label} className={cn('mt-0.5 size-4 shrink-0', g.className)} />
      <div className="min-w-0 flex-1">
        <p className="truncate text-xs font-medium">{pull.title}</p>
        <p className="truncate text-2xs text-ink-3 tabular">
          {[`#${pull.number}`, pull.draft && pull.state === 'open' ? 'Draft' : '', pull.author, timeAgo(Date.parse(pull.updatedAt))].filter(Boolean).join(' · ')}
        </p>
        {body && <p className="mt-0.5 line-clamp-3 text-2xs break-words whitespace-pre-line text-ink-2">{body}</p>}
      </div>
      <LinkActions url={pull.url} />
    </li>
  )
}

/** Open in a new tab, and copy the URL. */
function LinkActions({ url }: { url: string }) {
  const [copied, setCopied] = useState(false)
  const copy = () => {
    void navigator.clipboard.writeText(url).then(() => {
      setCopied(true)
      setTimeout(() => setCopied(false), 1200)
    })
  }
  return (
    <div className="flex shrink-0 items-center">
      <Tip label="Open on GitHub">
        <a href={url} target="_blank" rel="noopener noreferrer" aria-label="Open on GitHub" className={iconButton}>
          <IconVisit className="size-3.5" />
        </a>
      </Tip>
      <Tip label={copied ? 'Copied' : 'Copy link'}>
        <button type="button" onClick={copy} aria-label={copied ? 'Link copied' : 'Copy link'} className={iconButton}>
          <AnimatePresence mode="popLayout" initial={false}>
            <motion.span
              key={copied ? 'ok' : 'copy'}
              initial={{ opacity: 0, filter: 'blur(2px)' }}
              animate={{ opacity: 1, filter: 'blur(0px)' }}
              exit={{ opacity: 0, filter: 'blur(2px)' }}
              transition={{ duration: 0.15, ease }}
              className="grid place-items-center"
            >
              {copied ? <IconCheck className="size-3.5 text-running" /> : <IconCopy className="size-3.5" />}
            </motion.span>
          </AnimatePresence>
        </button>
      </Tip>
    </div>
  )
}

type Head = { name: string; create: boolean }

function NewPullForm({
  repo,
  status,
  provider,
  defaultBase,
  onDone,
}: {
  repo: string
  status: GitStatus
  provider: Provider
  defaultBase: string
  onDone: (url: string) => void
}) {
  const create = useCreatePull(repo)
  const write = usePullMessage(repo)
  const [head, setHead] = useState<Head>({ name: status.detached ? '' : status.branch, create: false })
  const [base, setBase] = useState(defaultBase)
  const [title, setTitle] = useState('')
  const [body, setBody] = useState('')
  const [writer, setWriter] = useState<Provider>(() => (localStorage.getItem(WRITER_KEY) as Provider | null) ?? provider)
  const busy = create.isPending || write.isPending
  const ready = !!head.name && !!base && head.name !== base && title.trim() !== '' && !busy
  const uncommitted = status.files.length

  const generate = (p: Provider) =>
    write.mutate(
      { provider: p, base, head: head.create ? undefined : head.name },
      {
        onSuccess: (m) => {
          setTitle(m.summary)
          setBody(m.description)
        },
      },
    )
  const submit = () => {
    if (!ready) return
    create.mutate({ head: head.name, base, create: head.create, title, body }, { onSuccess: (r) => onDone(r.url) })
  }
  const field = 'squircle w-full rounded-md bg-paper-2 px-2.5 text-xs placeholder:text-ink-3 focus-visible:bg-paper-3 disabled:opacity-60'

  return (
    <form
      aria-label="New pull request"
      className="space-y-1.5 border-b border-hairline px-3 pt-1 pb-3"
      onSubmit={(e) => {
        e.preventDefault()
        submit()
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
          e.preventDefault()
          submit()
        }
      }}
    >
      <div className="flex items-center gap-1.5">
        <HeadPicker repo={repo} status={status} value={head} onChange={setHead} />
        <IconInto aria-hidden className="size-3.5 shrink-0 text-ink-3" />
        <BasePicker repo={repo} status={status} value={base} onChange={setBase} />
      </div>
      <input
        value={title}
        disabled={write.isPending}
        onChange={(e) => setTitle(e.target.value)}
        placeholder={write.isPending ? `${PROVIDER_LABEL[writer]} is writing…` : 'Title (required)'}
        aria-label="Pull request title"
        maxLength={256}
        className={cn(field, 'h-8')}
      />
      <textarea
        value={body}
        onChange={(e) => setBody(e.target.value)}
        placeholder="Description"
        aria-label="Pull request description"
        rows={3}
        disabled={write.isPending}
        className={cn(field, 'field-sizing-content max-h-40 min-h-20 resize-none py-1.5')}
      />
      <div className="flex gap-1.5">
        <WriteButton
          writer={writer}
          busy={write.isPending}
          disabled={!base || !head.name || create.isPending}
          onWrite={() => generate(writer)}
          onPick={(p) => {
            setWriter(p)
            localStorage.setItem(WRITER_KEY, p)
            generate(p)
          }}
        />
        <button
          type="submit"
          disabled={!ready}
          className="squircle pressable flex h-8 min-w-0 flex-1 items-center justify-center rounded-md bg-ink px-3 text-xs font-medium text-paper transition-opacity duration-150 disabled:opacity-40"
        >
          <span className="truncate">{create.isPending ? 'Pushing and opening…' : 'Create pull request'}</span>
        </button>
      </div>
      {uncommitted > 0 && (
        <p className="text-2xs text-ink-3">
          {uncommitted} uncommitted {uncommitted === 1 ? 'file is' : 'files are'} not part of the pull request. Commit first to include {uncommitted === 1 ? 'it' : 'them'}.
        </p>
      )}
      {head.name && head.name === base && <p className="text-2xs text-error">A pull request needs two different branches.</p>}
      {(create.isError || write.isError) && <p className="text-2xs whitespace-pre-line text-error">{gitError(create.error) ?? gitError(write.error)}</p>}
    </form>
  )
}

const trigger =
  'squircle pressable flex h-8 min-w-0 flex-1 items-center gap-2 rounded-md bg-paper-2 px-2.5 text-left text-xs transition-colors duration-150 hover:bg-paper-3 disabled:opacity-60 data-[state=open]:bg-paper-3'

/** The branch the PR comes from: a local one, or a new one named by what was typed, branched from HEAD on create. */
function HeadPicker({ repo, status, value, onChange }: { repo: string; status: GitStatus; value: Head; onChange: (h: Head) => void }) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const branches = useBranches(repo, open)
  const local = (branches.data ?? []).filter((b) => !b.remote)
  const typed = query.trim()
  const from = status.detached ? 'HEAD' : status.branch
  const pick = (h: Head) => {
    onChange(h)
    setOpen(false)
    setQuery('')
  }
  const Glyph = value.create ? IconPlus : IconBranch

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button type="button" aria-label={value.name ? `From ${value.name}${value.create ? ', a new branch' : ''}. Change` : 'Pick the branch to merge from'} className={trigger}>
          <Glyph className={cn('size-3.5 shrink-0', value.create ? 'text-running' : 'text-ink-3')} />
          <span className={cn('min-w-0 flex-1 truncate font-medium', !value.name && 'text-ink-3')}>{value.name || 'From'}</span>
          <IconDown className="size-3 shrink-0 text-ink-3" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="squircle w-72 animate-none! rounded-lg border-hairline bg-paper p-1 shadow-none">
        <Command className="bg-transparent">
          <CommandInput value={query} onValueChange={setQuery} placeholder="Pick or name a new branch" className="h-8 text-xs" />
          <CommandList className="max-h-72">
            <CommandEmpty className="py-4 text-center text-xs text-ink-3">{branches.isPending ? 'Loading branches…' : 'No branch matches.'}</CommandEmpty>
            {typed && !local.some((b) => b.name === typed) && (
              <CommandGroup>
                <CommandItem value={`create ${typed}`} onSelect={() => pick({ name: typed, create: true })} className={item}>
                  <IconPlus className="size-3.5 text-running" />
                  <span className="min-w-0 flex-1 truncate">
                    New branch <span className="font-medium">{typed}</span>
                  </span>
                  <span className="shrink-0 text-2xs text-ink-3">from {from}</span>
                </CommandItem>
              </CommandGroup>
            )}
            {local.length > 0 && (
              <CommandGroup heading="Local" className={group}>
                {local.map((b) => (
                  <CommandItem key={b.name} value={b.name} onSelect={() => pick({ name: b.name, create: false })} className={item}>
                    {!value.create && value.name === b.name ? <IconCheck className="size-3.5 text-ink" aria-label="Picked" /> : <IconBranch className="size-3.5 text-ink-3" />}
                    <span className="min-w-0 flex-1 truncate">{b.name}</span>
                    {b.head && <span className="shrink-0 text-2xs text-ink-3">current</span>}
                  </CommandItem>
                ))}
              </CommandGroup>
            )}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  )
}

/** The branch the PR merges into: the remote's branches, named without the remote. */
function BasePicker({ repo, status, value, onChange }: { repo: string; status: GitStatus; value: string; onChange: (b: string) => void }) {
  const [open, setOpen] = useState(false)
  const branches = useBranches(repo, open)
  const remote = status.remotes.includes('origin') ? 'origin' : status.remotes[0]
  const names = (branches.data ?? []).filter((b) => b.remote && b.name.startsWith(`${remote}/`)).map((b) => b.name.slice(remote.length + 1))

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button type="button" disabled={!remote} aria-label={`Into ${value}. Change`} className={trigger}>
          <IconMerged className="size-3.5 shrink-0 text-ink-3" />
          <span className="min-w-0 flex-1 truncate font-medium">{value}</span>
          <IconDown className="size-3 shrink-0 text-ink-3" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="squircle w-72 animate-none! rounded-lg border-hairline bg-paper p-1 shadow-none">
        <Command className="bg-transparent">
          <CommandInput placeholder={`Branches on ${remote}`} className="h-8 text-xs" />
          <CommandList className="max-h-72">
            <CommandEmpty className="py-4 text-center text-xs text-ink-3">{branches.isPending ? 'Loading branches…' : 'No branch matches.'}</CommandEmpty>
            {names.map((n) => (
              <CommandItem
                key={n}
                value={n}
                onSelect={() => {
                  onChange(n)
                  setOpen(false)
                }}
                className={item}
              >
                {n === value ? <IconCheck className="size-3.5 text-ink" aria-label="Picked" /> : <IconBranch className="size-3.5 text-ink-3" />}
                <span className="min-w-0 flex-1 truncate">{n}</span>
              </CommandItem>
            ))}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  )
}
