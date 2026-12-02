import { motion } from 'motion/react'
import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import IconShield from '~icons/solar/shield-warning-bold-duotone'
import { isCodeChangeTool } from '../blocks/codeChangeTools'
import { shortPath } from '@/lib/format'
import type { Approval } from '@/lib/ws'
import { cn } from '@/lib/utils'

const ease = [0.23, 1, 0.32, 1] as const

// Same lazily loaded diff renderer as the transcript (see SessionView).
const CodeChangeView = lazy(() => import('../blocks/CodeChange').then((m) => ({ default: m.CodeChangeView })))

/** The part of a tool call a human needs to judge it. */
function preview(a: Approval): { label: string; body?: string; mono: boolean } {
  const i = a.input
  if (typeof i.command === 'string') return { label: 'Command', body: i.command, mono: true }
  // Claude's Edit carries old/new strings; Codex's file changes carry a ready diff in `content`.
  if (a.toolName === 'Edit' && typeof i.file_path === 'string' && typeof i.old_string === 'string') {
    const diff = [
      ...String(i.old_string ?? '').split('\n').map((l) => `- ${l}`),
      ...String(i.new_string ?? '').split('\n').map((l) => `+ ${l}`),
    ].join('\n')
    return { label: shortPath(i.file_path), body: diff, mono: true }
  }
  if ((a.toolName === 'Write' || a.toolName === 'Edit') && typeof i.file_path === 'string') {
    return { label: shortPath(i.file_path), body: String(i.content ?? ''), mono: true }
  }
  if (typeof i.file_path === 'string') return { label: shortPath(i.file_path), mono: true }
  if (typeof i.url === 'string') return { label: i.url, mono: true }
  return { label: a.toolName, body: JSON.stringify(i, null, 2), mono: true }
}

export function ApprovalCard({
  approval,
  focused,
  onDecide,
}: {
  approval: Approval
  focused: boolean
  onDecide: (decision: 'allow' | 'always' | 'deny', message?: string) => void
}) {
  const [denying, setDenying] = useState(false)
  const [note, setNote] = useState('')
  const allowRef = useRef<HTMLButtonElement>(null)
  const p = preview(approval)
  const plain = (
    <>
      <p className={cn('mt-1.5 truncate text-2xs text-ink-2', p.mono && 'font-mono')}>{p.label}</p>
      {p.body && (
        <pre className="mt-1.5 max-h-56 overflow-auto rounded-md bg-paper-2 p-2 font-mono text-2xs whitespace-pre-wrap text-ink-2">{p.body}</pre>
      )}
    </>
  )

  useEffect(() => {
    if (focused) allowRef.current?.focus({ preventScroll: true })
  }, [focused])

  return (
    <motion.div
      layout="position"
      initial={{ opacity: 0, transform: 'translateY(6px) scale(0.98)' }}
      animate={{ opacity: 1, transform: 'translateY(0px) scale(1)' }}
      exit={{ opacity: 0, transform: 'scale(0.98)', transition: { duration: 0.12 } }}
      transition={{ duration: 0.22, ease }}
      style={{ transformOrigin: 'bottom center' }}
      role="group"
      aria-label={`Approve ${approval.toolName}`}
      className="squircle rounded-lg border border-waiting/40 bg-paper p-3"
    >
      <div className="flex items-start gap-2">
        <IconShield className="mt-0.5 size-4 shrink-0 text-waiting" />
        <div className="min-w-0 flex-1">
          <p className="text-xs font-medium">{approval.title ?? `Claude wants to use ${approval.toolName}`}</p>
          {approval.description && <p className="mt-0.5 text-2xs text-ink-3">{approval.description}</p>}
          {isCodeChangeTool(approval.toolName) ? (
            // A proposed edit reads as the diff it will apply; the plain preview is the fallback while it loads or if it cannot parse.
            <div className="mt-2">
              <Suspense fallback={plain}>
                <CodeChangeView name={approval.toolName} input={approval.input} fallback={plain} />
              </Suspense>
            </div>
          ) : (
            plain
          )}
        </div>
      </div>

      {denying ? (
        <form
          className="mt-3 flex items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            onDecide('deny', note)
          }}
        >
          <input
            autoFocus
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Tell Claude what to do instead (optional)"
            className="h-7 flex-1 rounded-md bg-paper-2 px-2 text-xs outline-none placeholder:text-ink-3 focus:ring-1 focus:ring-ink-3/40"
            onKeyDown={(e) => e.key === 'Escape' && setDenying(false)}
          />
          <button type="submit" className="pressable h-7 rounded-md bg-error px-3 text-2xs font-medium text-paper">
            Deny
          </button>
        </form>
      ) : (
        <div className="mt-3 flex items-center gap-1.5">
          <button
            ref={allowRef}
            type="button"
            onClick={() => onDecide('allow')}
            className="pressable h-7 rounded-md bg-ink px-3 text-2xs font-medium text-paper"
          >
            Allow
          </button>
          {approval.canAlways && (
            <button
              type="button"
              onClick={() => onDecide('always')}
              className="pressable h-7 rounded-md bg-paper-2 px-3 text-2xs font-medium hover:bg-paper-3"
            >
              Always allow
            </button>
          )}
          <button
            type="button"
            onClick={() => setDenying(true)}
            className="pressable h-7 rounded-md px-3 text-2xs font-medium text-ink-3 hover:bg-paper-2 hover:text-ink"
          >
            Deny…
          </button>
        </div>
      )}
    </motion.div>
  )
}
