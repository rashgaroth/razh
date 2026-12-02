import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useRef, useState } from 'react'
import IconCheck from '~icons/solar/check-circle-bold-duotone'
import IconAsk from '~icons/solar/chat-round-question-mark-bold-duotone'
import type { Approval, Question } from '@/lib/ws'
import { cn } from '@/lib/utils'

const ease = [0.23, 1, 0.32, 1] as const

type Answers = Record<string, string[]>

function answerOf(q: Question, picked: string[], other: string) {
  const typed = other.trim()
  if (q.multiSelect) return typed ? [...picked, typed] : picked
  return typed ? [typed] : picked.slice(0, 1)
}

function QuestionBlock({
  q,
  picked,
  other,
  onPick,
  onOther,
  onSubmit,
  firstRef,
}: {
  q: Question
  picked: string[]
  other: string
  onPick: (label: string) => void
  onOther: (text: string) => void
  onSubmit: () => void
  firstRef?: React.Ref<HTMLButtonElement | HTMLInputElement>
}) {
  const hasOptions = q.options.length > 0
  return (
    <fieldset className="min-w-0 space-y-1.5">
      <legend className="flex items-baseline gap-2">
        {q.header && <span className="rounded-sm bg-paper-2 px-1.5 py-0.5 text-2xs font-medium tracking-wide text-ink-3 uppercase">{q.header}</span>}
        <span className="text-xs font-medium">{q.question}</span>
      </legend>

      {hasOptions && (
        <div role={q.multiSelect ? 'group' : 'radiogroup'} aria-label={q.question} className="grid gap-1 pt-1 sm:grid-cols-2">
          {q.options.map((o, i) => {
            const on = picked.includes(o.label) && (q.multiSelect || !other.trim())
            return (
              <button
                key={o.label}
                ref={i === 0 ? (firstRef as React.Ref<HTMLButtonElement>) : undefined}
                type="button"
                role={q.multiSelect ? 'checkbox' : 'radio'}
                aria-checked={on}
                onClick={() => onPick(o.label)}
                className={cn(
                  'squircle pressable flex items-start gap-2 rounded-md px-2.5 py-2 text-left transition-colors duration-150',
                  on ? 'bg-ink text-paper' : 'bg-paper-2 hover:bg-paper-3',
                )}
              >
                <span className="min-w-0 flex-1">
                  <span className="block text-xs font-medium">{o.label}</span>
                  {o.description && <span className={cn('block text-2xs', on ? 'text-paper/70' : 'text-ink-3')}>{o.description}</span>}
                </span>
                <AnimatePresence initial={false}>
                  {on && (
                    <motion.span
                      initial={{ opacity: 0, transform: 'scale(0.8)' }}
                      animate={{ opacity: 1, transform: 'scale(1)' }}
                      exit={{ opacity: 0, transform: 'scale(0.8)', transition: { duration: 0.1 } }}
                      transition={{ duration: 0.16, ease }}
                    >
                      <IconCheck className="size-4" />
                    </motion.span>
                  )}
                </AnimatePresence>
              </button>
            )
          })}
        </div>
      )}

      {q.allowOther && (
        <input
          ref={hasOptions ? undefined : (firstRef as React.Ref<HTMLInputElement>)}
          type={q.secret ? 'password' : 'text'}
          value={other}
          onChange={(e) => onOther(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
              e.preventDefault()
              onSubmit()
            }
          }}
          placeholder={hasOptions ? 'Or type your own answer' : 'Type your answer'}
          aria-label={hasOptions ? `Other answer to: ${q.question}` : q.question}
          autoComplete="off"
          className="h-8 w-full rounded-md bg-paper-2 px-2.5 text-xs outline-none placeholder:text-ink-3 focus:ring-1 focus:ring-ink-3/40"
        />
      )}
    </fieldset>
  )
}

/** Inline answer form for an agent's question (Claude's AskUserQuestion, Codex's requestUserInput). */
export function QuestionCard({
  approval,
  focused,
  onAnswer,
}: {
  approval: Approval
  focused: boolean
  /** Called with the answers, or with nothing when the user skips. */
  onAnswer: (answers?: Answers) => void
}) {
  const questions = approval.questions ?? []
  const [picked, setPicked] = useState<Answers>({})
  const [other, setOther] = useState<Record<string, string>>({})
  const firstRef = useRef<HTMLButtonElement | HTMLInputElement>(null)

  useEffect(() => {
    if (focused) firstRef.current?.focus({ preventScroll: true })
  }, [focused])

  const answers = Object.fromEntries(questions.map((q) => [q.id, answerOf(q, picked[q.id] ?? [], other[q.id] ?? '')]))
  const complete = questions.every((q) => answers[q.id].length > 0)

  function pick(q: Question, label: string) {
    setPicked((p) => {
      const cur = p[q.id] ?? []
      if (!q.multiSelect) return { ...p, [q.id]: [label] }
      return { ...p, [q.id]: cur.includes(label) ? cur.filter((l) => l !== label) : [...cur, label] }
    })
    // A single choice replaces a typed answer.
    if (!q.multiSelect) setOther((o) => ({ ...o, [q.id]: '' }))
  }

  const submit = () => complete && onAnswer(answers)

  return (
    <motion.div
      layout="position"
      initial={{ opacity: 0, transform: 'translateY(6px) scale(0.98)' }}
      animate={{ opacity: 1, transform: 'translateY(0px) scale(1)' }}
      exit={{ opacity: 0, transform: 'scale(0.98)', transition: { duration: 0.12 } }}
      transition={{ duration: 0.22, ease }}
      style={{ transformOrigin: 'bottom center' }}
      role="group"
      aria-label={approval.title ?? 'Question'}
      className="squircle rounded-lg border border-waiting/40 bg-paper p-3"
    >
      <div className="flex items-start gap-2">
        <IconAsk className="mt-0.5 size-4 shrink-0 text-waiting" />
        <div className="min-w-0 flex-1 space-y-3">
          <p className="text-2xs text-ink-3">{approval.title ?? 'A question for you'}</p>
          {questions.map((q, i) => (
            <QuestionBlock
              key={q.id}
              q={q}
              picked={picked[q.id] ?? []}
              other={other[q.id] ?? ''}
              onPick={(label) => pick(q, label)}
              onOther={(text) => setOther((o) => ({ ...o, [q.id]: text }))}
              onSubmit={submit}
              firstRef={i === 0 ? firstRef : undefined}
            />
          ))}
        </div>
      </div>

      <div className="mt-3 flex items-center gap-1.5 pl-6">
        <button
          type="button"
          onClick={submit}
          disabled={!complete}
          className="pressable h-7 rounded-md bg-ink px-3 text-2xs font-medium text-paper transition-opacity duration-150 disabled:opacity-30"
        >
          Answer
        </button>
        <button
          type="button"
          onClick={() => onAnswer()}
          className="pressable h-7 rounded-md px-3 text-2xs font-medium text-ink-3 hover:bg-paper-2 hover:text-ink"
        >
          Skip
        </button>
      </div>
    </motion.div>
  )
}
