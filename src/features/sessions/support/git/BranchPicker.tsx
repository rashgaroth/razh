import { useState } from 'react'
import IconDown from '~icons/solar/alt-arrow-down-bold-duotone'
import IconCheck from '~icons/solar/check-circle-bold'
import IconBranch from '~icons/solar/git-branch-bold-duotone'
import IconPlus from '~icons/solar/git-branch-plus-bold-duotone'
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { timeAgo } from '@/lib/format'
import { useBranches, type GitActionBody, type GitStatus } from './model'

export const item = 'gap-2 rounded-md px-2 py-1.5 text-xs data-[selected=true]:bg-paper-2 data-[selected=true]:text-ink'
export const group = '[&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:text-2xs [&_[cmdk-group-heading]]:text-ink-3'

/**
 * Current branch, and switching: local branches, remote ones not yet checked
 * out here (they become a local branch tracking the remote), or a new branch
 * named by what was typed. Git refuses a switch that would overwrite changes;
 * its reason shows under the bar.
 */
export function BranchPicker({ repo, status, run, busy }: { repo: string; status?: GitStatus; run: (b: GitActionBody) => void; busy: boolean }) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const branches = useBranches(repo, open)
  const all = branches.data ?? []
  const local = all.filter((b) => !b.remote)
  const localNames = new Set(local.map((b) => b.name))
  const remote = all.filter((b) => b.remote && !localNames.has(b.name.slice(b.name.indexOf('/') + 1)))
  const typed = query.trim()
  const label = status ? (status.detached ? 'Detached HEAD' : status.branch) : '…'

  const pick = (body: GitActionBody) => {
    setOpen(false)
    setQuery('')
    run(body)
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          disabled={!status || busy}
          aria-label={`Current branch ${label}. Switch branch`}
          className="squircle pressable flex h-8 min-w-0 flex-1 items-center gap-2 rounded-md bg-paper-2 px-2.5 text-left text-xs transition-colors duration-150 hover:bg-paper-3 disabled:opacity-60 data-[state=open]:bg-paper-3"
        >
          <IconBranch className="size-3.5 shrink-0 text-ink-3" />
          <span className="min-w-0 flex-1 truncate font-medium">{label}</span>
          <IconDown className="size-3 shrink-0 text-ink-3" />
        </button>
      </PopoverTrigger>
      {/* Opened many times a day: no entrance animation. */}
      <PopoverContent align="start" className="squircle w-72 animate-none! rounded-lg border-hairline bg-paper p-1 shadow-none">
        <Command className="bg-transparent">
          <CommandInput value={query} onValueChange={setQuery} placeholder="Filter or name a new branch" className="h-8 text-xs" />
          <CommandList className="max-h-80">
            <CommandEmpty className="py-4 text-center text-xs text-ink-3">{branches.isPending ? 'Loading branches…' : 'No branch matches.'}</CommandEmpty>
            {typed && !localNames.has(typed) && (
              <CommandGroup>
                <CommandItem value={`create ${typed}`} onSelect={() => pick({ action: 'branch', name: typed })} className={item}>
                  <IconPlus className="size-3.5 text-ink-3" />
                  <span className="min-w-0 flex-1 truncate">
                    Create branch <span className="font-medium">{typed}</span>
                  </span>
                  <span className="text-2xs text-ink-3">from {label}</span>
                </CommandItem>
              </CommandGroup>
            )}
            {local.length > 0 && (
              <CommandGroup heading="Local" className={group}>
                {local.map((b) => (
                  <CommandItem
                    key={b.name}
                    value={b.name}
                    onSelect={() => (b.head ? setOpen(false) : pick({ action: 'switch', branch: b.name }))}
                    className={item}
                  >
                    {b.head ? <IconCheck className="size-3.5 text-ink" aria-label="Current" /> : <IconBranch className="size-3.5 text-ink-3" />}
                    <span className="min-w-0 flex-1 truncate">{b.name}</span>
                    <span className="shrink-0 text-2xs text-ink-3 tabular">{timeAgo(b.time * 1000)}</span>
                  </CommandItem>
                ))}
              </CommandGroup>
            )}
            {remote.length > 0 && (
              <CommandGroup heading="Remote" className={group}>
                {remote.map((b) => (
                  <CommandItem key={b.name} value={b.name} onSelect={() => pick({ action: 'switch', branch: b.name, remote: true })} className={item}>
                    <IconBranch className="size-3.5 text-ink-3" />
                    <span className="min-w-0 flex-1 truncate">{b.name}</span>
                    <span className="shrink-0 text-2xs text-ink-3 tabular">{timeAgo(b.time * 1000)}</span>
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
