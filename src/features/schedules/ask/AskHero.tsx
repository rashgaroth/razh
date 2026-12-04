import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useRef, useState } from 'react'
import IconSend from '~icons/solar/arrow-up-bold'
import IconAlarm from '~icons/solar/alarm-bold-duotone'
import { hueStyle } from '@/features/sessions/support/hue'
import { FolderChip } from './FolderChip'
import { EXAMPLES, useStartAsk } from './start'

const ease = [0.23, 1, 0.32, 1] as const
/** How long each example stays as the placeholder. */
const TURN_MS = 3200

/**
 * The Schedules page with nothing scheduled yet: one centered field. What is
 * typed starts a talk with Scheduler, which asks what it needs before it
 * saves anything. The placeholder cycles through examples; Tab takes the one shown.
 */
export function AskHero({ onStart, onCancel }: { onStart: (sessionId: string) => void; /** Escape on the empty field, where the field opened from a button. */ onCancel?: () => void }) {
  const ask = useStartAsk(onStart)
  const [text, setText] = useState('')
  const [turn, setTurn] = useState(0)
  const field = useRef<HTMLTextAreaElement>(null)
  const example = EXAMPLES[turn % EXAMPLES.length]!

  useEffect(() => {
    field.current?.focus({ preventScroll: true })
  }, [])

  // The examples only turn while the field is empty and the tab is in view.
  useEffect(() => {
    if (text) return
    const t = setInterval(() => document.visibilityState === 'visible' && setTurn((n) => n + 1), TURN_MS)
    return () => clearInterval(t)
  }, [text])

  const send = () => ask.start(text) && setText('')

  return (
    <div className="grid h-full place-items-center overflow-y-auto px-6">
      <div className="-mt-[8vh] flex w-full max-w-2xl flex-col gap-5">
        <header className="space-y-2 text-center">
          <IconAlarm className="box-icon mx-auto size-8" style={hueStyle(140)} />
          <h1 className="text-xl font-semibold">What should run on a schedule?</h1>
          <p className="mx-auto max-w-[52ch] text-xs leading-relaxed text-ink-3">
            Say it in your own words. Claude asks what it needs to know and shows you the plan before anything is saved.
          </p>
        </header>

        <div className="squircle flex flex-col gap-1 rounded-lg bg-paper-2 p-1.5 focus-within:ring-1 focus-within:ring-ink-3/40">
          <div className="relative min-w-0 px-1.5">
            <textarea
              ref={field}
              value={text}
              rows={2}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Tab' && !e.shiftKey && !text) {
                  e.preventDefault()
                  setText(example)
                }
                if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault()
                  send()
                }
                if (e.key === 'Escape' && !text && onCancel) onCancel()
              }}
              aria-label="Describe a schedule"
              aria-description={`For example: ${example}. Tab fills it in.`}
              className="relative z-10 max-h-72 min-h-12 w-full resize-none bg-transparent py-1 text-sm leading-5 outline-none [field-sizing:content]"
            />
            {/* A drawn placeholder, so the examples can cross-fade; the real one cannot animate. */}
            {!text && (
              <div aria-hidden className="pointer-events-none absolute inset-x-1.5 top-1 flex items-center gap-2 text-sm leading-5 text-ink-3">
                <AnimatePresence mode="popLayout" initial={false}>
                  <motion.span
                    key={turn}
                    initial={{ opacity: 0, transform: 'translateY(6px)', filter: 'blur(2px)' }}
                    animate={{ opacity: 1, transform: 'translateY(0px)', filter: 'blur(0px)' }}
                    exit={{ opacity: 0, transform: 'translateY(-6px)', filter: 'blur(2px)', transition: { duration: 0.16 } }}
                    transition={{ duration: 0.24, ease }}
                    className="truncate"
                  >
                    {example}
                  </motion.span>
                </AnimatePresence>
                <kbd className="shrink-0 rounded-sm bg-paper-3 px-1 font-mono text-2xs text-ink-3">Tab</kbd>
              </div>
            )}
          </div>
          {/* The toolbar under the text, like the chat composer's: where the talk happens, then Send. */}
          <div className="flex items-center gap-2">
            <FolderChip value={ask.cwd} home={ask.home} onChange={ask.setFolder} />
            <span className="min-w-0 truncate text-2xs text-ink-3">Schedules made here run in this folder.</span>
            <button
              type="button"
              onClick={send}
              disabled={!text.trim() || !ask.ready}
              aria-label="Start"
              className="squircle pressable ml-auto grid size-8 shrink-0 place-items-center rounded-md bg-ink text-paper transition-opacity duration-150 disabled:opacity-30"
            >
              <IconSend className="size-4" />
            </button>
          </div>
        </div>

        <div className="flex flex-wrap justify-center gap-1.5">
          {EXAMPLES.slice(0, 3).map((ex) => (
            <button
              key={ex}
              type="button"
              onClick={() => {
                setText(ex)
                field.current?.focus()
              }}
              className="squircle pressable rounded-md bg-paper-2/60 px-2.5 py-1 text-2xs text-ink-2 transition-colors duration-150 hover:bg-paper-2 hover:text-ink"
            >
              {ex}
            </button>
          ))}
        </div>
        <p className="text-center text-2xs text-ink-3">
          You can also type <code className="font-mono">@Scheduler</code> in any Claude chat.
        </p>
      </div>
    </div>
  )
}
