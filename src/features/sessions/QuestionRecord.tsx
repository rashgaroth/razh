import IconCheck from '~icons/solar/check-circle-bold'
import IconAsk from '~icons/solar/chat-round-question-mark-bold-duotone'
import IconPen from '~icons/solar/pen-new-round-bold-duotone'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { askRecord, type AskOption, type AskStatus } from '@/lib/askRecord'
import { cn } from '@/lib/utils'

const STATUS: Record<AskStatus, string> = {
  answered: 'Answered',
  skipped: 'Skipped',
  unanswered: 'Not answered',
  pending: 'Waiting for an answer',
}

/** One option as a row of the record: the picked one carries the green fill, ring and check. */
function OptionRow({ option }: { option: AskOption }) {
  const row = (
    <span
      className={cn(
        'squircle flex w-fit max-w-full items-start gap-1.5 rounded-md px-2 py-1 text-xs',
        option.picked ? 'bg-running/10 font-medium text-ink ring-1 ring-running/40 ring-inset' : 'text-ink-3',
      )}
    >
      {option.picked ? (
        <IconCheck className="mt-px size-3.5 shrink-0 text-running" />
      ) : (
        <span aria-hidden className="grid size-3.5 shrink-0 translate-y-px place-items-center">
          <span className="size-2 rounded-full ring-1 ring-ink-3/45" />
        </span>
      )}
      <span className="min-w-0">
        {option.label}
        {option.picked && <span className="sr-only"> (picked)</span>}
      </span>
    </span>
  )
  if (!option.description || option.description === option.label) return <li>{row}</li>
  return (
    <li>
      <Tooltip>
        <TooltipTrigger asChild>
          <span tabIndex={0} className="block w-fit max-w-full rounded-md outline-none focus-visible:ring-1 focus-visible:ring-ink-3/50">
            {row}
          </span>
        </TooltipTrigger>
        <TooltipContent side="top" align="start" className="max-w-80">
          {option.description}
        </TooltipContent>
      </Tooltip>
    </li>
  )
}

/** An AskUserQuestion call in the transcript, drawn as the questions and the answers given. */
export function QuestionRecord({
  input,
  result,
  agent,
}: {
  input: Record<string, unknown>
  result?: { content: string; is_error: boolean }
  agent: string
}) {
  const record = askRecord(input, result)
    const count = record.questions.length

  return (
    <figure className="squircle my-2 max-w-[64ch] rounded-lg border border-hairline px-3.5 pt-2.5 pb-3.5">
      <figcaption className="flex items-center gap-1.5 text-2xs text-ink-3">
        <IconAsk className="size-3.5" />
        <span>
          {agent} asked {count === 1 ? 'a question' : `${count} questions`}
        </span>
        <span aria-hidden>·</span>
        <span className={cn(record.status === 'pending' && 'text-waiting')}>{STATUS[record.status]}</span>
      </figcaption>

      <dl className="mt-3 space-y-4">
        {record.questions.map((q) => (
          <div key={q.question}>
            <dt>
              {q.header && <span className="block text-2xs font-medium tracking-wide text-ink-3 uppercase">{q.header}</span>}
              <span className="mt-0.5 block text-xs leading-relaxed font-medium text-pretty text-ink">{q.question}</span>
            </dt>
            {/* While it waits, the live question card below carries the options. */}
            {record.status !== 'pending' && (
              <dd className="mt-1.5 -ml-2">
                <ul className="space-y-0.5">
                  {q.options.map((o) => (
                    <OptionRow key={o.label} option={o} />
                  ))}
                  {q.custom && (
                    <li className="squircle flex w-fit max-w-full items-start gap-1.5 rounded-md bg-running/10 px-2 py-1 text-xs font-medium text-ink ring-1 ring-running/40 ring-inset">
                      <IconPen className="mt-px size-3.5 shrink-0 text-running" />
                      <span className="min-w-0 break-words">{q.custom}</span>
                    </li>
                  )}
                </ul>
              </dd>
            )}
          </div>
        ))}
      </dl>
    </figure>
  )
}
