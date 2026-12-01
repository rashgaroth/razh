import { useQueryClient } from '@tanstack/react-query'
import { useLayoutEffect, useRef, useState } from 'react'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { api } from '@/lib/api'
import type { SessionRow } from '@/lib/types'
import { cn } from '@/lib/utils'

/**
 * The session title in the chat header. Double-click (or Enter / F2 while it
 * has focus) turns it into a field in the same type, so nothing jumps; Enter
 * or leaving the field saves, Escape keeps the old title. The list updates at
 * once and rolls back if the save fails.
 */
export function SessionTitle({ session }: { session: SessionRow }) {
  const queryClient = useQueryClient()
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState('')
  const [failed, setFailed] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const label = useRef<HTMLSpanElement>(null)

  useLayoutEffect(() => {
    if (editing) input.current?.select()
  }, [editing])

  function start() {
    setDraft(session.summary)
    setFailed(false)
    setEditing(true)
  }

  function stop(save: boolean) {
    if (!editing) return
    setEditing(false)
    requestAnimationFrame(() => label.current?.focus({ preventScroll: true }))
    const title = draft.replace(/\s+/g, ' ').trim()
    if (!save || !title || title === session.summary) return
    const rename = (rows?: SessionRow[]) =>
      rows?.map((r) => (r.sessionId === session.sessionId ? { ...r, summary: title, customTitle: title } : r))
    queryClient.setQueryData<SessionRow[]>(['sessions'], rename)
    api('/api/sessions/rename', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ sessionId: session.sessionId, provider: session.provider, title }),
    })
      .catch(() => setFailed(true))
      .finally(() => void queryClient.invalidateQueries({ queryKey: ['sessions'] }))
  }

  if (editing)
    return (
      <input
        ref={input}
        value={draft}
        maxLength={200}
        aria-label="Session title"
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => stop(true)}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return
          if (e.key === 'Enter') {
            e.preventDefault()
            stop(true)
          }
          if (e.key === 'Escape') {
            e.preventDefault()
            e.stopPropagation()
            stop(false)
          }
        }}
        className="squircle -mx-1.5 min-w-0 flex-1 rounded-md bg-paper-2 px-1.5 outline-none ring-1 ring-ink-3/40"
      />
    )

  return (
    <Tooltip delayDuration={600}>
      <TooltipTrigger asChild>
        <span
          ref={label}
          role="button"
          tabIndex={0}
          aria-label={`${session.summary}. Rename session`}
          onDoubleClick={start}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === 'F2') {
              e.preventDefault()
              start()
            }
          }}
          className={cn(
            'squircle -mx-1.5 min-w-0 cursor-text truncate rounded-md px-1.5 transition-colors duration-150 outline-none hover:bg-paper-2 focus-visible:ring-1 focus-visible:ring-ink-3/40',
            failed && 'text-error',
          )}
        >
          {session.summary}
        </span>
      </TooltipTrigger>
      <TooltipContent side="bottom" align="start">
        {failed ? 'Could not rename. Double-click to try again' : 'Double-click to rename'}
      </TooltipContent>
    </Tooltip>
  )
}
