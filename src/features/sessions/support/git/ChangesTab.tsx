import { AnimatePresence, motion } from 'motion/react'
import { useMemo, useState } from 'react'
import IconCheck from '~icons/solar/check-linear'
import IconMinus from '~icons/solar/minus-linear'
import IconDown from '~icons/solar/alt-arrow-down-bold-duotone'
import IconClean from '~icons/solar/checklist-minimalistic-bold-duotone'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { patchChanges } from '../../blocks/changes'
import { PROVIDER_LABEL, type Provider } from '@/lib/types'
import { cn } from '@/lib/utils'
import { CodeChangesView } from '../../blocks/CodeChange'
import { EmptyState } from '@/components/EmptyState'
import { ProviderIcon } from '@/components/ProviderIcon'
import { gitError, useCommitMessage, useFileDiff, useGitAction, type FileCode, type GitFile, type GitStatus } from './model'

const ease = [0.23, 1, 0.32, 1] as const
// Each row is a tile tinted by what happened to the file: green added, amber modified, red deleted.
const CODE: Record<FileCode, { label: string; text: string; row: string; open: string }> = {
  M: { label: 'Modified', text: 'text-diff-mod', row: 'bg-diff-mod/7 hover:bg-diff-mod/12', open: 'bg-diff-mod/12' },
  A: { label: 'New', text: 'text-diff-add', row: 'bg-diff-add/7 hover:bg-diff-add/12', open: 'bg-diff-add/12' },
  D: { label: 'Deleted', text: 'text-diff-del', row: 'bg-diff-del/7 hover:bg-diff-del/12', open: 'bg-diff-del/12' },
  R: { label: 'Renamed', text: 'text-diff-mod', row: 'bg-diff-mod/7 hover:bg-diff-mod/12', open: 'bg-diff-mod/12' },
  U: { label: 'Conflicted', text: 'text-error', row: 'bg-error/7 hover:bg-error/12', open: 'bg-error/12' },
}

type Check = 'on' | 'off' | 'mixed'
/** A rename commits both of its paths. */
const pathsOf = (f: GitFile) => (f.oldPath ? [f.path, f.oldPath] : [f.path])

/**
 * Working tree changes, GitHub Desktop style: every changed file starts
 * checked, and the checked files are what the next commit records. Checking
 * only picks; the index is untouched until Commit. A row opens its diff
 * against HEAD. The commit form sits at the foot.
 */
export function ChangesTab({ repo, status, provider }: { repo: string; status?: GitStatus; provider: Provider }) {
  const [openPath, setOpenPath] = useState<string>()
  // Left-out files, so new changes arrive checked.
  const [excluded, setExcluded] = useState<ReadonlySet<string>>(new Set())
  const files = status?.files ?? []

  const toggle = (targets: GitFile[], on: boolean) =>
    setExcluded((prev) => {
      const next = new Set(prev)
      for (const f of targets) {
        if (on) next.delete(f.path)
        else next.add(f.path)
      }
      return next
    })

  if (!status) return <div className="flex-1" />
  const picked = files.filter((f) => !excluded.has(f.path))
  const all: Check = picked.length === files.length ? 'on' : picked.length === 0 ? 'off' : 'mixed'

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {files.length === 0 ? (
        <EmptyState icon={IconClean} hue={145} title="No local changes">
          Files the session edits show up here to review and commit.
        </EmptyState>
      ) : (
        <div className="min-h-0 flex-1 overflow-y-auto pt-2 pb-2">
          <div className="flex items-center gap-2.5 px-4 py-1.5">
            <Checkbox value={all} onChange={(on) => toggle(files, on)} label={all === 'on' ? 'Leave all files out' : 'Include all files'} />
            <span className="flex-1 text-2xs text-ink-3 tabular">
              {picked.length === files.length ? `${files.length} changed ${files.length === 1 ? 'file' : 'files'}` : `${picked.length} of ${files.length} files picked`}
              {status.truncated && ', showing the first 2,000'}
            </span>
          </div>
          <ul className="space-y-1">
            {files.map((f) => (
              <FileRow
                key={f.path}
                repo={repo}
                file={f}
                check={excluded.has(f.path) ? 'off' : 'on'}
                onCheck={(on) => toggle([f], on)}
                open={openPath === f.path}
                onToggle={() => setOpenPath(openPath === f.path ? undefined : f.path)}
              />
            ))}
          </ul>
        </div>
      )}
      <CommitForm repo={repo} status={status} paths={picked.flatMap(pathsOf)} count={picked.length} provider={provider} />
    </div>
  )
}

function FileRow({
  repo,
  file,
  check,
  onCheck,
  open,
  onToggle,
}: {
  repo: string
  file: GitFile
  check: Check
  onCheck: (on: boolean) => void
  open: boolean
  onToggle: () => void
}) {
  const name = file.path.split('/').pop() ?? file.path
  const dir = file.path.slice(0, -name.length - 1)
  const code = CODE[file.code]
  return (
    <li>
      <div className={cn('squircle mx-2 flex items-center gap-2.5 rounded-md pl-2 transition-colors duration-150', open ? code.open : code.row)}>
        <Checkbox value={check} onChange={onCheck} label={`${check === 'on' ? 'Leave out' : 'Include'} ${file.path}`} />
        <button type="button" onClick={onToggle} aria-expanded={open} className="flex min-w-0 flex-1 items-center gap-2 py-1.5 pr-3 text-left">
          <span className="min-w-0 flex-1">
            <span className="block truncate text-xs font-medium">{name}</span>
            <span className="block truncate font-mono text-2xs text-ink-3">
              {file.oldPath ? `from ${file.oldPath}` : dir || './'}
            </span>
          </span>
          <span aria-label={code.label} className={cn('w-3 shrink-0 text-center font-mono text-2xs font-semibold', code.text)}>
            {file.code}
          </span>
        </button>
      </div>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.22, ease }}
            className="overflow-hidden"
          >
            <div className="px-2 pt-1 pb-2">
              <FileDiffView repo={repo} file={file} />
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </li>
  )
}

function FileDiffView({ repo, file }: { repo: string; file: GitFile }) {
  const diff = useFileDiff(repo, file)
  const changes = useMemo(() => patchChanges(diff.data?.patch ?? ''), [diff.data?.patch])
  if (diff.isPending) return <div className="squircle h-16 rounded-lg bg-paper-2/60" />
  if (diff.isError) return <p className="px-1 text-2xs text-error">{gitError(diff.error)}</p>
  if (changes.length === 0) return <p className="px-1 text-2xs text-ink-3">No text changes to show (binary file or mode change).</p>
  return <CodeChangesView changes={changes} error={diff.data?.truncated ? 'Diff cut at 1 MB.' : undefined} />
}

/** A tri-state checkbox drawn by hand: no native inputs in this app. */
function Checkbox({ value, onChange, label }: { value: Check; onChange: (on: boolean) => void; label: string }) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={value === 'mixed' ? 'mixed' : value === 'on'}
      aria-label={label}
      onClick={() => onChange(value !== 'on')}
      className={cn(
        'pressable grid size-4 shrink-0 place-items-center rounded-[5px] border transition-colors duration-150',
        value === 'off' ? 'border-ink-3/60 bg-paper hover:border-ink-2' : 'border-ink bg-ink text-paper',
      )}
    >
      {value === 'on' && <IconCheck className="size-3" />}
      {value === 'mixed' && <IconMinus className="size-3" />}
    </button>
  )
}

export const WRITER_KEY = 'razh:commit-writer'

function CommitForm({ repo, status, paths, count, provider }: { repo: string; status: GitStatus; paths: string[]; count: number; provider: Provider }) {
  const commit = useGitAction(repo)
  const write = useCommitMessage(repo)
  const [summary, setSummary] = useState('')
  const [description, setDescription] = useState('')
  // The writer is remembered once picked; until then it is the session's own agent.
  const [writer, setWriter] = useState<Provider>(() => (localStorage.getItem(WRITER_KEY) as Provider | null) ?? provider)
  const branch = status.detached ? 'detached HEAD' : status.branch
  const ready = count > 0 && summary.trim() !== '' && !commit.isPending && !write.isPending
  const generate = (p: Provider) =>
    write.mutate({ provider: p, paths }, {
      onSuccess: (m) => {
        setSummary(m.summary)
        setDescription(m.description)
      },
    })
  const submit = () => {
    if (!ready) return
    commit.mutate(
      { action: 'commit', summary, description, paths },
      {
        onSuccess: () => {
          setSummary('')
          setDescription('')
        },
      },
    )
  }
  const field = 'squircle w-full rounded-md bg-paper-2 px-2.5 text-xs placeholder:text-ink-3 focus-visible:bg-paper-3'

  return (
    <form
      className="shrink-0 space-y-1.5 border-t border-hairline p-3"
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
      <input value={summary} disabled={write.isPending} onChange={(e) => setSummary(e.target.value)} placeholder={write.isPending ? `${PROVIDER_LABEL[writer]} is writing…` : 'Summary (required)'} aria-label="Commit summary" className={cn(field, 'h-8 disabled:opacity-60')} />
      <textarea
        value={description}
        onChange={(e) => setDescription(e.target.value)}
        placeholder="Description"
        aria-label="Commit description"
        rows={2}
        disabled={write.isPending}
        className={cn(field, 'disabled:opacity-60 field-sizing-content max-h-32 min-h-14 resize-none py-1.5')}
      />
      <div className="flex gap-1.5">
        <WriteButton
          writer={writer}
          busy={write.isPending}
          disabled={count === 0 || commit.isPending}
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
          <span className="truncate">
            {commit.isPending ? 'Committing…' : count > 0 ? `Commit ${count} ${count === 1 ? 'file' : 'files'} to ${branch}` : `Commit to ${branch}`}
          </span>
        </button>
      </div>
      {(commit.isError || write.isError) && (
        <p className="text-2xs whitespace-pre-line text-error">{gitError(commit.error) ?? gitError(write.error)}</p>
      )}
    </form>
  )
}

/**
 * Has Claude or Codex write the summary and description from what is count.
 * The mark turns while it writes; the chevron picks the other agent and writes at once.
 */
export function WriteButton({
  writer,
  busy,
  disabled,
  onWrite,
  onPick,
}: {
  writer: Provider
  busy: boolean
  disabled: boolean
  onWrite: () => void
  onPick: (p: Provider) => void
}) {
  const off = disabled || busy
  return (
    <div className="squircle flex h-8 shrink-0 overflow-hidden rounded-md bg-paper-2 text-xs">
      <button
        type="button"
        disabled={off}
        onClick={onWrite}
        aria-label={`Write the message with ${PROVIDER_LABEL[writer]}`}
        className="pressable flex items-center gap-1.5 pr-2 pl-2.5 font-medium transition-colors duration-150 hover:bg-paper-3 disabled:opacity-60 disabled:hover:bg-transparent"
      >
        <span aria-hidden className={cn('grid size-3.5 place-items-center', busy && (writer === 'claude' ? 'mark-claude' : 'mark-codex'))}>
          <ProviderIcon provider={writer} className="size-3.5" />
        </span>
        <span>{busy ? 'Writing…' : 'Write'}</span>
      </button>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            disabled={off}
            aria-label="Pick who writes the message"
            className="pressable grid w-6 place-items-center border-l border-hairline text-ink-3 transition-colors duration-150 hover:bg-paper-3 hover:text-ink disabled:opacity-60 disabled:hover:bg-transparent data-[state=open]:bg-paper-3"
          >
            <IconDown className="size-3" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          side="top"
          align="start"
          className="squircle min-w-48 rounded-lg border-hairline bg-paper p-1 shadow-none duration-150 ease-out data-[state=closed]:duration-100"
        >
          <DropdownMenuLabel className="text-2xs font-medium tracking-wide text-ink-3 uppercase">Write with</DropdownMenuLabel>
          <DropdownMenuRadioGroup value={writer} onValueChange={(v) => onPick(v as Provider)}>
            {(['claude', 'codex'] as const).map((p) => (
              <DropdownMenuRadioItem key={p} value={p} className="gap-2 rounded-md py-1.5 pr-2 pl-7 text-xs focus:bg-paper-2">
                <ProviderIcon provider={p} className="size-3.5" />
                <span className="flex-1">{PROVIDER_LABEL[p]}</span>
                <span className="text-2xs text-ink-3">{p === 'claude' ? 'Haiku, fast' : 'low effort'}</span>
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}
