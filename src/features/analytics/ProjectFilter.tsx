import { useState } from 'react'
import IconDown from '~icons/solar/alt-arrow-down-bold-duotone'
import IconCheck from '~icons/solar/check-circle-bold'
import IconFolder from '~icons/solar/folder-2-bold-duotone'
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from '@/components/ui/command'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { projectName, shortPath } from '@/lib/format'

const item = 'gap-2 rounded-md px-2 py-1.5 text-xs data-[selected=true]:bg-paper-2 data-[selected=true]:text-ink'

/** Narrows Analytics to one project folder, or every project (`undefined`). Searchable by name or path. */
export function ProjectFilter({ value, projects, onChange }: { value?: string; projects: string[]; onChange: (v?: string) => void }) {
  const [open, setOpen] = useState(false)
  const pick = (v?: string) => {
    setOpen(false)
    onChange(v)
  }
  const label = value ? projectName(value) : 'All projects'

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={`Project: ${label}. Change project`}
          className="squircle pressable flex h-9 max-w-56 items-center gap-2 rounded-lg bg-paper-2 px-3 text-xs font-medium transition-colors duration-150 hover:bg-paper-3 data-[state=open]:bg-paper-3"
        >
          <IconFolder className="size-3.5 shrink-0 text-ink-3" />
          <span className="min-w-0 truncate">{label}</span>
          <IconDown className="size-3 shrink-0 text-ink-3" />
        </button>
      </PopoverTrigger>
      {/* Opened often while reading: no entrance animation. */}
      <PopoverContent align="end" className="squircle w-80 animate-none! rounded-lg border-hairline bg-paper p-1 shadow-none">
        <Command className="bg-transparent">
          <CommandInput placeholder="Filter projects" className="h-8 text-xs" />
          <CommandList className="max-h-80">
            <CommandEmpty className="py-4 text-center text-xs text-ink-3">No project matches.</CommandEmpty>
            <CommandItem value="All projects" onSelect={() => pick(undefined)} className={item}>
              {value ? <IconFolder className="size-3.5 text-ink-3" /> : <IconCheck className="size-3.5 text-ink" aria-label="Selected" />}
              <span className="font-medium">All projects</span>
            </CommandItem>
            {projects.map((p) => (
              <CommandItem key={p} value={p} onSelect={() => pick(p)} className={item}>
                {p === value ? <IconCheck className="size-3.5 shrink-0 text-ink" aria-label="Selected" /> : <IconFolder className="size-3.5 shrink-0 text-ink-3" />}
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{projectName(p)}</span>
                  <span className="block truncate font-mono text-2xs text-ink-3">{shortPath(p)}</span>
                </span>
              </CommandItem>
            ))}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  )
}
