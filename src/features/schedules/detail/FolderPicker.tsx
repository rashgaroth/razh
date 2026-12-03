import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import IconFolder from '~icons/solar/folder-2-bold-duotone'
import IconFinder from '~icons/solar/folder-open-bold-duotone'
import { Command, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { api } from '@/lib/api'
import { tilde } from '@/lib/format'
import { cn } from '@/lib/utils'

type Place = { path: string; name: string }
type Places = { home: string; pinned: Place[]; recent: Place[] }

const item = 'gap-2.5 rounded-md px-2 py-1.5 text-xs data-[selected=true]:bg-paper-2 data-[selected=true]:text-ink'

/** The folder a schedule runs in: home, pinned and recent folders, or the macOS folder dialog. */
export function FolderPicker({ value, onChange }: { value: string; onChange: (path: string) => void }) {
  const [open, setOpen] = useState(false)
  const [problem, setProblem] = useState<string>()
  const places = useQuery({ queryKey: ['places'], queryFn: () => api<Places>('/api/fs/places') })
  const home = places.data?.home ?? ''
  const list: Place[] = places.data ? [{ path: home, name: 'Home' }, ...places.data.pinned, ...places.data.recent] : []

  const pick = (path: string) => {
    setOpen(false)
    setProblem(undefined)
    if (path !== value) onChange(path)
  }

  async function finder() {
    setOpen(false)
    try {
      const res = await api<{ path?: string }>('/api/fs/choose', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ start: value }),
      })
      if (res.path) pick(res.path)
    } catch {
      setProblem('The folder dialog did not open.')
    }
  }

  return (
    <div className="space-y-1">
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <button
            type="button"
            className={cn('squircle pressable flex h-8 w-full items-center gap-2 rounded-md bg-paper-2 px-2.5 text-left hover:bg-paper-3', open && 'bg-paper-3')}
          >
            <IconFolder className="size-3.5 shrink-0 text-ink-3" />
            {/* rtl keeps the folder end of a long path visible; the bidi isolate keeps `~/` in place. */}
            <span className="min-w-0 flex-1 truncate text-left font-mono text-xs" dir="rtl">
              <bdi>{tilde(value, home)}</bdi>
            </span>
          </button>
        </PopoverTrigger>
        <PopoverContent align="start" sideOffset={6} className="squircle w-80 overflow-hidden rounded-lg border-hairline bg-paper p-0 shadow-none">
          <Command loop className="bg-transparent">
            <CommandInput placeholder="Search folders" className="text-xs" />
            <CommandList className="max-h-72 p-1">
              <CommandGroup>
                <CommandItem value="choose folder finder" onSelect={() => void finder()} className={item}>
                  <IconFinder className="size-4 text-ink-3" />
                  <span className="flex-1">Choose folder…</span>
                  <span className="text-2xs text-ink-3">Finder</span>
                </CommandItem>
                {list.map((p) => (
                  <CommandItem key={p.path} value={p.path} onSelect={() => pick(p.path)} className={item}>
                    <IconFolder className="size-4 text-ink-3" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate">{p.name}</span>
                      <span className="block truncate font-mono text-2xs text-ink-3">{tilde(p.path, home)}</span>
                    </span>
                  </CommandItem>
                ))}
              </CommandGroup>
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
      {problem && <p className="text-2xs text-error">{problem}</p>}
    </div>
  )
}
