import { useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { HistoryMessage, Provider } from '@/lib/types'
import { listen, send as wsSend, subscribe, type Approval, type Attachment, type PermissionMode, type RunStatus } from '@/lib/ws'

export type NewSessionOptions = { cwd: string; model?: string; effort?: string; permissionMode: 'default' | 'acceptEdits' | 'plan' | 'bypassPermissions' }

type LiveState = {
  status: RunStatus
  error?: string
  /** Messages received live since the last history fetch. */
  tail: HistoryMessage[]
  /** Text of the assistant block that is still streaming. */
  draft: string
  approvals: Approval[]
  lastCost?: number
  /** The run's permission mode, as last reported by the server. */
  mode?: PermissionMode
  /** While in plan mode: the mode the session returns to once the plan is approved. */
  afterPlan?: PermissionMode
}

/** An attachment as the composer holds it: the payload plus a preview URL for the optimistic message. */
export type Attached = Attachment & { id: string; url: string; /** Image number, matching its `[Image #n]` marker in the text. */ n?: number }

/** Modes the app can ask for; the server may report others (e.g. `auto`) that it only shows. */
export type AppMode = NewSessionOptions['permissionMode']

export type SendOptions = { attachments?: Attached[]; permissionMode?: AppMode; newSession?: NewSessionOptions }

const initial = (status: RunStatus = 'idle'): LiveState => ({ status, tail: [], draft: '', approvals: [] })

export function useLiveSession(sessionId: string | undefined, provider: Provider = 'claude', initialStatus?: RunStatus) {
  const queryClient = useQueryClient()
  const [state, setState] = useState(() => initial(initialStatus))
  // A new session starts from a clean slate (the panels that use this stay mounted across sessions).
  const [forId, setForId] = useState(sessionId)
  if (forId !== sessionId) {
    setForId(sessionId)
    setState(initial(initialStatus))
  }
  const tailRef = useRef(state.tail)
  useEffect(() => {
    tailRef.current = state.tail
  }, [state.tail])

  useEffect(() => {
    if (!sessionId) return
    const unsubscribe = subscribe(sessionId, provider)
    // The transcript on disk is canonical once a turn stops (finished, interrupted
    // or failed): reload it, then drop only the tail entries that existed at that
    // point, so a message sent meanwhile stays visible.
    const settle = () => {
      const settled = new Set(tailRef.current.map((m) => m.uuid))
      void queryClient.invalidateQueries({ queryKey: ['sessions'] })
      void queryClient.invalidateQueries({ queryKey: ['context', sessionId] })
      void queryClient
        .refetchQueries({ queryKey: ['messages', sessionId] })
        .then(() => setState((s) => ({ ...s, tail: s.tail.filter((m) => !settled.has(m.uuid)) })))
    }

    const unlisten = listen((e) => {
      if (e.sessionId !== sessionId) return
      switch (e.type) {
        case 'status':
          setState((s) => ({
            ...s,
            status: e.status,
            error: e.error,
            mode: e.permissionMode ?? s.mode,
            // Claude's status always carries its mode; Codex's never does, so its afterPlan stays put.
            afterPlan: e.permissionMode ? e.afterPlan : s.afterPlan,
            draft: e.status === 'idle' || e.status === 'error' ? '' : s.draft,
          }))
          if (e.status === 'idle' || e.status === 'error') settle()
          break
        case 'delta':
          setState((s) => ({ ...s, draft: s.draft + e.text }))
          break
        case 'message':
          // User turns are shown optimistically on send; only tool results come back here.
          if (e.message.type === 'user' && e.message.content.every((b) => b.type === 'text' || b.type === 'image' || b.type === 'document')) break
          setState((s) => ({
            ...s,
            draft: e.message.content.some((b) => b.type === 'text') ? '' : s.draft,
            tail: [...s.tail, e.message],
          }))
          break
        case 'approval':
          setState((s) =>
            s.approvals.some((a) => a.id === e.approval.id) ? s : { ...s, approvals: [...s.approvals, e.approval] },
          )
          break
        case 'approval-done':
          setState((s) => ({ ...s, approvals: s.approvals.filter((a) => a.id !== e.id) }))
          break
        case 'turn-end':
          setState((s) => ({ ...s, lastCost: e.costUsd }))
          break
      }
    })
    return () => {
      unlisten()
      unsubscribe()
    }
  }, [sessionId, provider, queryClient])

  const send = useCallback(
    (text: string, { attachments = [], permissionMode, newSession }: SendOptions = {}) => {
      if (!sessionId) return
      const optimistic: HistoryMessage = {
        uuid: `local-${crypto.randomUUID()}`,
        type: 'user',
        sentAfter: queryClient.getQueryData<HistoryMessage[]>(['messages', sessionId])?.length ?? 0,
        content: [
          ...attachments.map((a) =>
            a.kind === 'pdf' ? { type: 'document' as const, title: a.name } : { type: 'image' as const, url: a.url },
          ),
          ...(text ? [{ type: 'text' as const, text }] : []),
        ],
      }
      setState((s) => ({ ...s, status: 'running', error: undefined, mode: permissionMode ?? s.mode, tail: [...s.tail, optimistic] }))
      void wsSend({
        type: 'send',
        sessionId,
        provider,
        text,
        attachments: attachments.map(({ kind, name, mediaType, data }) => ({ kind, name, mediaType, data })),
        permissionMode,
        newSession,
      })
    },
    [sessionId, provider, queryClient],
  )

  /** Switches the permission mode without sending a message (a bare `/plan`). */
  const setMode = useCallback(
    (mode: AppMode) => {
      if (!sessionId) return
      setState((s) => ({ ...s, mode }))
      void wsSend({ type: 'mode', sessionId, provider, permissionMode: mode })
    },
    [sessionId, provider],
  )

  /** In plan mode: picks the mode the session returns to once the plan is approved. */
  const setAfterPlan = useCallback(
    (mode: AppMode) => {
      if (!sessionId) return
      setState((s) => ({ ...s, afterPlan: mode }))
      void wsSend({ type: 'mode', sessionId, provider, permissionMode: mode, afterPlan: true })
    },
    [sessionId, provider],
  )

  const decide = useCallback(
    (id: string, decision: 'allow' | 'always' | 'deny', message?: string, answers?: Record<string, string[]>) => {
      if (!sessionId) return
      setState((s) => ({ ...s, approvals: s.approvals.filter((a) => a.id !== id) }))
      void wsSend({ type: 'decide', sessionId, provider, id, decision, message, answers })
    },
    [sessionId, provider],
  )

  const interrupt = useCallback(() => {
    if (sessionId) void wsSend({ type: 'interrupt', sessionId, provider })
  }, [sessionId, provider])

  return { ...state, send, setMode, setAfterPlan, decide, interrupt }
}
