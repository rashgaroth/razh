import { useState } from 'react'
import IconNew from '~icons/solar/pen-new-square-bold-duotone'
import { ProviderIcon } from '@/components/ProviderIcon'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useModelInfo } from '../new/models'
import { addPending } from '../new/pending'
import { loadPrefs, MODES, parseModel } from '../new/prefs'
import { carriedModeOf } from '../useLiveSession'
import { FolderCommand } from './FolderCommand'
import { api } from '@/lib/api'
import { projectName } from '@/lib/format'

/**
 * The sidebar's new-session button. Opens a folder picker that starts an empty
 * session (like Clear) with the New session page's saved model and effort, and
 * the open session's permission mode (the saved one when none is open);
 * the first message typed into the chat creates it. Folders come from four
 * places: the open session's folder, the macOS dialog, a typed path, and the
 * folders RAZH already knows (pinned, then every folder with sessions).
 */
export function NewSessionMenu({
  currentCwd,
  currentSessionId,
  onOpen,
  onNotice,
}: {
  currentCwd?: string
  /** The open session, whose permission mode a new one keeps. */
  currentSessionId?: string
  onOpen: (sessionId: string) => void
  onNotice: (text: string) => void
}) {
  const [open, setOpen] = useState(false)

  // Read again on every open: the New session page may have changed them.
  const [prefs, setPrefs] = useState(loadPrefs)
  const { provider, model } = parseModel(prefs.model)
  const info = useModelInfo(prefs.model)
  const effort = info?.supportedEffortLevels?.includes(prefs.effort) ? prefs.effort : undefined
  // Read on every open, like the prefs: the open session may have switched modes since.
  const carried = open ? carriedModeOf(currentSessionId) : undefined
  const mode = carried ?? prefs.mode
  const modeLabel = MODES.find((m) => m.value === mode)?.label ?? 'Ask'

  function reset(next: boolean) {
    setOpen(next)
    if (next) setPrefs(loadPrefs())
  }

  async function start(cwd: string) {
    reset(false)
    let sessionId: string = crypto.randomUUID()
    if (provider === 'codex') {
      // Codex assigns thread ids, so the thread exists before the chat opens.
      try {
        const res = await api<{ sessionId: string }>('/api/codex/threads', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ cwd, model, effort, permissionMode: mode }),
        })
        sessionId = res.sessionId
      } catch (err) {
        onNotice(err instanceof Error ? err.message.replace(/^\d+ /, '') : 'Could not start Codex.')
        return
      }
    }
    addPending({ sessionId, provider, cwd, model, effort, permissionMode: mode, prompt: '', createdAt: Date.now() })
    onOpen(sessionId)
  }

  return (
    <Popover open={open} onOpenChange={reset}>
      <Tooltip>
        <TooltipTrigger asChild>
          <PopoverTrigger asChild>
            <button
              type="button"
              aria-label="New session"
              className="squircle pressable grid size-8 shrink-0 place-items-center rounded-md bg-paper-2 text-ink-3 transition-colors duration-150 hover:bg-paper-3 hover:text-ink data-[state=open]:bg-ink data-[state=open]:text-paper"
            >
              <IconNew className="size-4" />
            </button>
          </PopoverTrigger>
        </TooltipTrigger>
        <TooltipContent side="bottom">New session</TooltipContent>
      </Tooltip>

      <PopoverContent align="end" sideOffset={6} className="squircle w-80 overflow-hidden rounded-lg border-hairline bg-paper p-0 shadow-none">
        <FolderCommand
          here={currentCwd}
          hereLabel={
            currentCwd && (
              <>
                New in <span className="font-semibold">{projectName(currentCwd)}</span>
              </>
            )
          }
          onPick={(path) => void start(path)}
          onNotice={(text) => {
            reset(false)
            onNotice(text)
          }}
          footer={
            <>
              <ProviderIcon provider={provider} className="size-3" />
              <span className="min-w-0 truncate">
                {info?.displayName ?? 'Default model'} · {modeLabel}
                {carried && ' (this session)'}
              </span>
            </>
          }
        />
      </PopoverContent>
    </Popover>
  )
}
