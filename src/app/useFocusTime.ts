import { useEffect, useRef } from 'react'
import { api } from '@/lib/api'
import type { Provider, SessionRow } from '@/lib/types'

/**
 * Counts the time RAZH is watched, for the Work part of Analytics. Every tick
 * counts while this tab is visible, its window is the one in front, and the
 * person did something in the last few minutes or a session is running (so
 * watching a long turn counts). Only one window can hold focus, so two open
 * tabs never count the same minute twice.
 */

const TICK_S = 15
const FLUSH_MS = 60_000
const IDLE_MS = 5 * 60_000
/** What the server takes for one entry; a stalled timer never loses a whole batch to it. */
const MAX_SECONDS = 120
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

type Entry = { sessionId: string | null; provider?: Provider; seconds: number }

/** `open`: the session on screen (null on a page without one); `sessions` tells whether any is running. */
export function useFocusTime(open: { sessionId: string; provider: Provider } | null, sessions: SessionRow[] | undefined) {
  const state = useRef({ open, sessions })
  useEffect(() => {
    state.current = { open, sessions }
  })

  useEffect(() => {
    let lastInput = Date.now()
    const pending = new Map<string, Entry>()
    const onInput = () => void (lastInput = Date.now())
    const events = ['keydown', 'pointerdown', 'pointermove', 'wheel'] as const
    for (const e of events) window.addEventListener(e, onInput, { passive: true })

    const tick = setInterval(() => {
      const { open, sessions } = state.current
      if (document.visibilityState !== 'visible' || !document.hasFocus()) return
      const busy = sessions?.some((s) => s.runStatus === 'running' || s.runStatus === 'waiting')
      if (!busy && Date.now() - lastInput > IDLE_MS) return
      const sessionId = open && UUID.test(open.sessionId) ? open.sessionId : null
      const key = sessionId ?? ''
      const entry = pending.get(key) ?? { sessionId, provider: sessionId ? open?.provider : undefined, seconds: 0 }
      entry.seconds += TICK_S
      pending.set(key, entry)
    }, TICK_S * 1000)

    const flush = () => {
      if (!pending.size) return
      const entries = [...pending.values()].map((e) => ({ ...e, seconds: Math.min(e.seconds, MAX_SECONDS) }))
      pending.clear()
      // keepalive lets the last minute reach the server when the tab is closing.
      void api('/api/work/focus', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ entries }),
        keepalive: true,
      }).catch(() => undefined)
    }
    const flushing = setInterval(flush, FLUSH_MS)
    window.addEventListener('pagehide', flush)

    return () => {
      clearInterval(tick)
      clearInterval(flushing)
      window.removeEventListener('pagehide', flush)
      for (const e of events) window.removeEventListener(e, onInput)
      flush()
    }
  }, [])
}
