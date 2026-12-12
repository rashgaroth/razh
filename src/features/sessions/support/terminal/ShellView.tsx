import { FitAddon } from '@xterm/addon-fit'
import { Terminal } from '@xterm/xterm'
import '@xterm/xterm/css/xterm.css'
import { useEffect, useRef, useState } from 'react'
import IconRestart from '~icons/solar/restart-bold-duotone'
import { useResolvedTheme } from '@/lib/theme'
import { listen, send, useConnected } from '@/lib/ws'
import { xtermTheme } from './xtermTheme'

/**
 * The session's interactive shell: xterm.js on the server's PTY over the live
 * socket. Leaving the view detaches; the shell keeps running and its output
 * is replayed on the next attach.
 */
export default function ShellView({ sessionId, cwd }: { sessionId: string; cwd: string }) {
  const host = useRef<HTMLDivElement>(null)
  const term = useRef<Terminal>(null)
  const [exited, setExited] = useState(false)
  const theme = useResolvedTheme()
  const connected = useConnected()

  const open = () => {
    const t = term.current
    if (!t) return
    setExited(false)
    void send({ type: 'term-open', sessionId, cwd, cols: t.cols, rows: t.rows })
  }

  useEffect(() => {
    const el = host.current!
    const t = new Terminal({
      fontFamily: '"Geist Mono", ui-monospace, "SF Mono", monospace',
      fontSize: 12,
      lineHeight: 1.2,
      cursorBlink: true,
      scrollback: 5000,
      macOptionIsMeta: true,
      theme: xtermTheme(),
    })
    const fit = new FitAddon()
    t.loadAddon(fit)
    t.open(el)
    term.current = t
    // A hidden or collapsed column has no size to fit to.
    const size = () => el.clientWidth > 0 && el.clientHeight > 0 && fit.fit()
    size()
    // Measure again once the mono font is in, or the grid is sized for the fallback.
    void document.fonts.ready.then(size)
    const resized = new ResizeObserver(size)
    resized.observe(el)

    const typed = t.onData((data) => void send({ type: 'term-input', sessionId, data }))
    const sized = t.onResize(({ cols, rows }) => void send({ type: 'term-resize', sessionId, cols, rows }))
    const off = listen((e) => {
      if (e.sessionId !== sessionId) return
      if (e.type === 'term-data') {
        if (e.replay) t.reset()
        t.write(e.data)
      } else if (e.type === 'term-exit') setExited(true)
    })
    void send({ type: 'term-open', sessionId, cwd, cols: t.cols, rows: t.rows })
    t.focus()

    return () => {
      resized.disconnect()
      off()
      typed.dispose()
      sized.dispose()
      void send({ type: 'term-detach', sessionId })
      term.current = null
      t.dispose()
    }
  }, [sessionId, cwd])

  // Colors follow the app theme.
  useEffect(() => {
    if (term.current) term.current.options.theme = xtermTheme()
  }, [theme])

  // A reconnect lost the subscription; attach again. The shell replays if it survived, or a new one starts.
  const wasConnected = useRef(connected)
  useEffect(() => {
    if (connected && !wasConnected.current) {
      term.current?.reset()
      open()
    }
    wasConnected.current = connected
  })

  const restart = () => {
    term.current?.reset()
    void send({ type: 'term-kill', sessionId })
    open()
    term.current?.focus()
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex h-8 shrink-0 items-center gap-2 pr-1.5 pl-3">
        <span className="min-w-0 flex-1 truncate font-mono text-2xs text-ink-3" title={cwd}>
          {cwd}
        </span>
        <button
          type="button"
          onClick={restart}
          aria-label="Restart shell"
          className="pressable grid size-6 place-items-center rounded-md text-ink-3 transition-colors duration-150 hover:bg-paper-2 hover:text-ink"
        >
          <IconRestart className="size-3.5" />
        </button>
      </div>
      <div className="relative mx-3 mb-3 min-h-0 flex-1 overflow-hidden rounded-lg bg-term p-2">
        <div ref={host} className="size-full" />
        {exited && (
          <div className="absolute inset-x-2 bottom-2 flex items-center gap-2 rounded-md bg-paper-3/95 px-3 py-2 text-xs text-ink-2">
            <span className="flex-1">Shell exited.</span>
            <button type="button" onClick={open} className="pressable rounded-md bg-ink px-2.5 py-1 text-2xs font-medium text-paper">
              Start again
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
