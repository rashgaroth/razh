import { useQuery } from '@tanstack/react-query'
import { useMemo, useState } from 'react'
import IconDown from '~icons/solar/alt-arrow-down-bold-duotone'
import IconFolder from '~icons/solar/folder-with-files-bold-duotone'
import IconHome from '~icons/solar/home-2-bold-duotone'
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { StatusDot } from '@/features/sessions/list/SessionList'
import { api } from '@/lib/api'
import { projectName, shortPath } from '@/lib/format'
import type { SessionRow } from '@/lib/types'
import type { Context } from './model'

const item = 'gap-2 rounded-md px-2 py-1.5 text-xs data-[selected=true]:bg-paper-2 data-[selected=true]:text-ink'

/**
 * Picks what the page shows: every project (the home folder), one project, or
 * one session running in this app (its run reports what it has right now).
 * Projects come from the session list, most recent first.
 */
export function ContextPicker({ value, onChange }: { value: Context; onChange: (c: Context) => void }) {
  const [open, setOpen] = useState(false)
  const sessions = useQuery({ queryKey: ['sessions'], queryFn: () => api<SessionRow[]>('/api/sessions') })

  const projects = useMemo(() => {
    const byCwd = new Map<string, SessionRow[]>()
    for (const s of sessions.data ?? []) {
      if (!s.cwd || s.archived) continue
      byCwd.set(s.cwd, [...(byCwd.get(s.cwd) ?? []), s])
    }
    // Sessions arrive newest first, so a project's first row dates it.
    return [...byCwd.entries()].map(([cwd, rows]) => ({ cwd, live: rows.filter((r) => r.provider === 'claude' && r.runStatus !== undefined) }))
  }, [sessions.data])

  const session = value.sessionId ? sessions.data?.find((s) => s.sessionId === value.sessionId) : undefined
  const label = session ? session.summary : value.cwd ? projectName(value.cwd) : 'All projects'
  const pick = (c: Context) => {
    onChange(c)
    setOpen(false)
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={`Showing ${label}. Change`}
          className="squircle pressable flex h-8 w-full items-center gap-2 rounded-md bg-paper-2 px-2.5 text-left text-xs transition-colors duration-150 hover:bg-paper-3 data-[state=open]:bg-paper-3"
        >
          {value.cwd ? <IconFolder className="size-3.5 shrink-0 text-ink-3" /> : <IconHome className="size-3.5 shrink-0 text-ink-3" />}
          <span className="shrink-0 text-ink-3">Showing</span>
          <span className="min-w-0 flex-1 truncate font-medium">{label}</span>
          <IconDown className="size-3 shrink-0 text-ink-3" />
        </button>
      </PopoverTrigger>
      {/* Opened many times a day from the keyboard: no entrance animation. */}
      <PopoverContent align="start" className="squircle w-(--radix-popover-trigger-width) min-w-72 animate-none! rounded-lg border-hairline bg-paper p-1 shadow-none">
        <Command className="bg-transparent">
          <CommandInput placeholder="Project or session" className="h-8 text-xs" />
          <CommandList className="max-h-80">
            <CommandEmpty className="py-4 text-center text-xs text-ink-3">Nothing matches.</CommandEmpty>
            <CommandGroup>
              <CommandItem value="all projects home" onSelect={() => pick({})} className={item}>
                <IconHome className="size-3.5 text-ink-3" />
                <span className="flex-1">All projects</span>
                <span className="text-2xs text-ink-3">user, plugins, claude.ai</span>
              </CommandItem>
            </CommandGroup>
            <CommandGroup heading="Projects" className="[&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:text-2xs [&_[cmdk-group-heading]]:text-ink-3">
              {projects.map((p) => (
                <div key={p.cwd}>
                  <CommandItem value={`${projectName(p.cwd)} ${p.cwd}`} onSelect={() => pick({ cwd: p.cwd })} className={item}>
                    <IconFolder className="size-3.5 text-ink-3" />
                    <span className="min-w-0 flex-1 truncate">{projectName(p.cwd)}</span>
                    <span className="max-w-40 truncate font-mono text-2xs text-ink-3">{shortPath(p.cwd)}</span>
                  </CommandItem>
                  {p.live.map((s) => (
                    <CommandItem
                      key={s.sessionId}
                      value={`${s.summary} ${projectName(p.cwd)} ${s.sessionId}`}
                      onSelect={() => pick({ cwd: p.cwd, sessionId: s.sessionId })}
                      className={`${item} pl-7`}
                    >
                      <StatusDot live={false} status={s.runStatus} />
                      <span className="min-w-0 flex-1 truncate">{s.summary}</span>
                      <span className="text-2xs text-ink-3">running here</span>
                    </CommandItem>
                  ))}
                </div>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  )
}
