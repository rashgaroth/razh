import { useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { HistoryMessage, Provider } from '@/lib/types'
import { listen, send as wsSend, subscribe, type Approval, type Attached, type Compaction, type PermissionMode, type Phase, type RunStatus, type SubAgent } from '@/lib/ws'
import { startOptions } from './new/pending'
import { textOf, undelivered } from './timeline'

export type NewSessionOptions = { cwd: string; model?: string; effort?: string; permissionMode: 'default' | 'acceptEdits' | 'plan' | 'bypassPermissions' }

type LiveState = {
  status: RunStatus
  error?: string
  /** Codex's code for the failure, when it gave one. */
  errorCode?: string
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
  /** What the running turn is doing, and since when the turn has run (ms). */
  phase?: Phase
  since?: number
  /** The claude.ai link while Remote Control is on. */
  remote?: string
  /** The latest compaction, from its start until the chat lets it go. */
  compaction?: Compaction
  /** Subagents of the latest turn, for the agent tabs. */
  agents: SubAgent[]
}

export type { Attached } from '@/lib/ws'

/** Modes the app can ask for; the server may report others (e.g. `auto`) that it only shows. */
export type AppMode = NewSessionOptions['permissionMode']

export type SendOptions = {
  attachments?: Attached[]
  permissionMode?: AppMode
  /** Model and effort picked in the composer; sent only once picked, so an untouched session keeps its own. */
  model?: string
  effort?: string
  newSession?: NewSessionOptions
}

const initial = (status: RunStatus = 'idle'): LiveState => ({ status, tail: [], draft: '', approvals: [], agents: [] })

/** The last mode each session reported in this tab, and the one plan mode returns to. */
const seenModes = new Map<string, { mode: PermissionMode; afterPlan?: PermissionMode }>()

/**
 * The mode a new session started from one in `mode` should take: the one
 * plan mode returns to while planning (a fresh session never starts in plan),
 * else the mode itself. Undefined for a mode the app does not offer (the CLI's
 * auto or dontAsk) or one not known, so the New session default applies
 * instead of Ask.
 */
export function carriedMode(mode?: PermissionMode, afterPlan?: PermissionMode): AppMode | undefined {
  const m = mode === 'plan' ? afterPlan : mode
  return m === 'default' || m === 'acceptEdits' || m === 'bypassPermissions' ? m : undefined
}

/** `carriedMode` of a session this tab has heard from. */
export function carriedModeOf(sessionId?: string) {
  const seen = sessionId ? seenModes.get(sessionId) : undefined
  return seen && carriedMode(seen.mode, seen.afterPlan)
}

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
    // point, so a message sent meanwhile stays visible. A prompt the transcript
    // never got (its send failed) stays too, or the user's text would be lost.
    const settle = () => {
      const settled = new Set(tailRef.current.map((m) => m.uuid))
      void queryClient.invalidateQueries({ queryKey: ['sessions'] })
      void queryClient.invalidateQueries({ queryKey: ['context', sessionId] })
      void queryClient.refetchQueries({ queryKey: ['messages', sessionId] }).then(() =>
        setState((s) => {
          const kept = undelivered(queryClient.getQueryData<HistoryMessage[]>(['messages', sessionId]) ?? [], s.tail)
          return { ...s, tail: s.tail.filter((m) => !settled.has(m.uuid) || kept.has(m.uuid)) }
        }),
      )
    }

    const unlisten = listen((e) => {
      if (e.sessionId !== sessionId) return
      switch (e.type) {
        case 'status':
          if (e.permissionMode) seenModes.set(sessionId, { mode: e.permissionMode, afterPlan: e.afterPlan })
          setState((s) => ({
            ...s,
            status: e.status,
            error: e.error,
            errorCode: e.errorCode,
            mode: e.permissionMode ?? s.mode,
            // Claude's status always carries its mode; Codex's never does, so its afterPlan stays put.
            afterPlan: e.permissionMode ? e.afterPlan : s.afterPlan,
            draft: e.status === 'idle' || e.status === 'error' ? '' : s.draft,
            // A turn's clock starts when it first runs and stops when it settles; a run joined midway counts from now.
            ...(e.status === 'running' ? { since: s.since ?? Date.now(), phase: s.phase ?? { kind: 'thinking' } } : {}),
            ...(e.status === 'idle' || e.status === 'error' ? { since: undefined, phase: undefined } : {}),
          }))
          if (e.status === 'idle' || e.status === 'error') settle()
          break
        case 'delta':
          setState((s) => ({ ...s, draft: s.draft + e.text }))
          break
        case 'phase':
          // A replay on subscribe carries the turn's real start.
          setState((s) => ({ ...s, phase: { kind: e.phase, tool: e.tool, retry: e.retry }, since: e.since ?? s.since }))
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
        case 'remote':
          setState((s) => ({ ...s, remote: e.url }))
          break
        case 'compact': {
          const { type: _t, sessionId: _s, ...c } = e
          // An end keeps the start time it followed, so the view can tell how long it took.
          setState((s) => ({ ...s, compaction: { ...c, since: c.since ?? s.compaction?.since } }))
          break
        }
        case 'agents':
          setState((s) => ({ ...s, agents: e.agents }))
          break
        case 'moved':
          // `/clear` (here or from a phone) continues in a new session; the open view follows it.
          void queryClient.invalidateQueries({ queryKey: ['sessions'] })
          if (location.hash === `#sessions/${sessionId}`) location.hash = `sessions/${e.to}`
          break
      }
    })
    return () => {
      unlisten()
      unsubscribe()
    }
  }, [sessionId, provider, queryClient])

  const send = useCallback(
    (text: string, { attachments = [], permissionMode, model, effort, newSession }: SendOptions = {}) => {
      if (!sessionId) return
      const optimistic: HistoryMessage = {
        uuid: `local-${crypto.randomUUID()}`,
        type: 'user',
        sentAfter: queryClient.getQueryData<HistoryMessage[]>(['messages', sessionId])?.length ?? 0,
        content: [
          ...attachments.map((a) =>
            a.kind === 'image'
              ? { type: 'image' as const, url: a.url }
              : { type: 'document' as const, title: a.name, mediaType: a.mediaType, ...(a.kind === 'text' && { text: a.data }) },
          ),
          ...(text ? [{ type: 'text' as const, text }] : []),
        ],
      }
      setState((s) => ({
        ...s,
        status: 'running',
        error: undefined,
        errorCode: undefined,
        mode: permissionMode ?? s.mode,
        // Between turns a local prompt left in the tail is one that never reached the
        // transcript; sending the same text again (Retry) replaces it instead of doubling it.
        tail: [...(s.status === 'idle' || s.status === 'error' ? s.tail.filter((m) => !m.uuid.startsWith('local-') || textOf(m) !== textOf(optimistic)) : s.tail), optimistic],
        // A prompt goes to the model first; a message queued mid-turn keeps the turn's clock.
        since: s.since ?? Date.now(),
        phase: s.since ? s.phase : { kind: 'thinking' },
      }))
      void wsSend({
        type: 'send',
        sessionId,
        provider,
        text,
        attachments: attachments.map(({ kind, name, mediaType, data }) => ({ kind, name, mediaType, data })),
        permissionMode,
        model,
        effort,
        // Every send to a session opened in this tab names its folder, so a first message lost on the way cannot strand the next.
        newSession: newSession ?? startOptions(sessionId),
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

  /** Forgets everything shown live, after the conversation was reset. */
  const reset = useCallback(() => setState(initial()), [])

  /** Lets a finished or failed compaction go once the chat has shown it. */
  const dismissCompaction = useCallback(() => setState((s) => (s.compaction?.state === 'running' ? s : { ...s, compaction: undefined })), [])

  return { ...state, send, setMode, setAfterPlan, decide, interrupt, reset, dismissCompaction }
}
