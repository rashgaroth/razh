import IconSchedules from '~icons/solar/alarm-bold-duotone'
import IconSessionPanel from '~icons/solar/chat-round-dots-bold-duotone'
import IconGit from '~icons/solar/git-branch-bold-duotone'
import IconSearchSessions from '~icons/solar/list-bold-duotone'
import IconFind from '~icons/solar/magnifer-zoom-in-bold-duotone'
import IconTerminalPanel from '~icons/solar/programming-bold-duotone'
import IconAnalytics from '~icons/solar/chart-2-bold-duotone'
import IconNew from '~icons/solar/add-circle-bold-duotone'
import IconMonitor from '~icons/solar/monitor-bold-duotone'
import IconMoon from '~icons/solar/moon-bold-duotone'
import IconSettings from '~icons/solar/settings-bold-duotone'
import IconTools from '~icons/solar/plug-circle-bold-duotone'
import IconSun from '~icons/solar/sun-2-bold-duotone'
import IconWorkspaces from '~icons/solar/layers-bold-duotone'
import { CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList, CommandShortcut } from '@/components/ui/command'
import { projectName, timeAgo } from '@/lib/format'
import { setTheme } from '@/lib/theme'
import type { SessionRow } from '@/lib/types'
import { keysOf, type HotkeyId } from './hotkeys'
import type { View } from './Rail'

type Target = { kind: 'session'; id: string } | { kind: 'view'; view: View } | { kind: 'hotkey'; id: HotkeyId }

/** A shortcut's keys at the end of its row. */
const Keys = ({ id }: { id: HotkeyId }) => <CommandShortcut className="font-mono text-2xs tracking-normal text-ink-3">{keysOf(id)}</CommandShortcut>

/**
 * Opened by keyboard many times a day, so it opens and closes instantly:
 * no enter/exit animation by design.
 */
export function CommandPalette({
  open,
  onOpenChange,
  sessions,
  canFind,
  onPick,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  sessions: SessionRow[]
  /** A session is open, so Find in this session has something to search. */
  canFind: boolean
  onPick: (t: Target) => void
}) {
  return (
    <CommandDialog
      open={open}
      onOpenChange={onOpenChange}
      showCloseButton={false}
      className="squircle top-[18%] translate-y-0 animate-none! rounded-xl border-hairline bg-paper shadow-none sm:max-w-xl"
    >
      <CommandInput placeholder="Jump to a session or run a command" />
      <CommandList className="max-h-[52vh]">
        <CommandEmpty>Nothing matches.</CommandEmpty>
        <CommandGroup heading="Actions">
          <CommandItem onSelect={() => onPick({ kind: 'view', view: 'new' })}>
            <IconNew /> New session
          </CommandItem>
          <CommandItem onSelect={() => onPick({ kind: 'view', view: 'schedules' })}>
            <IconSchedules /> Schedules
            <Keys id="schedules" />
          </CommandItem>
          <CommandItem onSelect={() => onPick({ kind: 'view', view: 'workspaces' })}>
            <IconWorkspaces /> Workspaces
          </CommandItem>
          <CommandItem onSelect={() => onPick({ kind: 'view', view: 'analytics' })}>
            <IconAnalytics /> Analytics
          </CommandItem>
          <CommandItem onSelect={() => onPick({ kind: 'view', view: 'tools' })}>
            <IconTools /> MCP & Skills
          </CommandItem>
          <CommandItem onSelect={() => onPick({ kind: 'view', view: 'settings' })}>
            <IconSettings /> Settings
          </CommandItem>
          <CommandItem onSelect={() => (setTheme('light'), onOpenChange(false))}><IconSun /> Light theme</CommandItem>
          <CommandItem onSelect={() => (setTheme('dark'), onOpenChange(false))}><IconMoon /> Dark theme</CommandItem>
          <CommandItem onSelect={() => (setTheme('system'), onOpenChange(false))}><IconMonitor /> System theme</CommandItem>
        </CommandGroup>
        <CommandGroup heading="Shortcuts">
          {canFind && (
            <CommandItem onSelect={() => onPick({ kind: 'hotkey', id: 'find' })}>
              <IconFind /> Find in this session
              <Keys id="find" />
            </CommandItem>
          )}
          <CommandItem onSelect={() => onPick({ kind: 'hotkey', id: 'search-sessions' })}>
            <IconSearchSessions /> Search sessions
            <Keys id="search-sessions" />
          </CommandItem>
          <CommandItem onSelect={() => onPick({ kind: 'hotkey', id: 'session-panel' })}>
            <IconSessionPanel /> Session panel
            <Keys id="session-panel" />
          </CommandItem>
          <CommandItem onSelect={() => onPick({ kind: 'hotkey', id: 'terminal-panel' })}>
            <IconTerminalPanel /> Terminal panel
            <Keys id="terminal-panel" />
          </CommandItem>
          <CommandItem onSelect={() => onPick({ kind: 'hotkey', id: 'git' })}>
            <IconGit /> Git panel
            <Keys id="git" />
          </CommandItem>
        </CommandGroup>
        <CommandGroup heading="Sessions">
          {sessions.slice(0, 200).map((s) => (
            <CommandItem
              key={s.sessionId}
              value={`${s.summary} ${projectName(s.cwd)} ${s.sessionId}`}
              onSelect={() => onPick({ kind: 'session', id: s.sessionId })}
            >
              <span className="min-w-0 flex-1 truncate">{s.summary}</span>
              <span className="shrink-0 text-2xs text-ink-3">
                {projectName(s.cwd)} · {timeAgo(s.lastModified)}
              </span>
            </CommandItem>
          ))}
        </CommandGroup>
      </CommandList>
    </CommandDialog>
  )
}
