import IconClose from '~icons/solar/close-linear'
import { useTodoActions, type Todo } from './todos'

/**
 * The chat's to-do note: a ruled paper slip in handwriting, pinned on top of
 * the Session tab, with what Claude left for the user to do. Items stay where
 * they were written; ticking one strikes it through, like on paper.
 */
export function TodoNote({ sessionId, todos }: { sessionId: string; todos: Todo[] }) {
  const { toggle, remove, clearDone } = useTodoActions(sessionId)
  const left = todos.filter((t) => !t.done).length

  return (
    <section aria-label="Your to-dos" className="todo-note">
      <div className="todo-paper">
        <header className="todo-band flex items-baseline gap-2 px-3.5">
          <h3 className="font-hand text-[18px] text-note-ink">{left ? 'Your turn' : 'All done'}</h3>
          <span className="font-hand text-[15px] text-note-ink-2 tabular">{left ? `${left} left` : `${todos.length} ticked`}</span>
          {left < todos.length && (
            <button
              type="button"
              onClick={clearDone}
              className="pressable ml-auto font-hand text-[15px] text-note-ink-2 underline decoration-1 underline-offset-[3px] transition-colors duration-150 hover:text-note-ink"
            >
              clear ticked
            </button>
          )}
        </header>
        <ul className="todo-lines px-3.5 pb-3">
          {todos.map((t) => (
            <li key={t.id} className="todo-item group flex items-start">
              <button
                type="button"
                role="checkbox"
                aria-checked={t.done}
                onClick={() => toggle(t.id, !t.done)}
                className="flex min-w-0 flex-1 items-start gap-2 text-left"
              >
                <svg aria-hidden viewBox="0 0 20 20" className="todo-box mt-1 size-4 shrink-0">
                  <path d="M2.6 4.1C6.6 3 12.9 3.7 17.3 2.8c-.2 4.6.5 9.2-.2 13.9-4.7.7-9.6-.3-14.1.5.4-4.4-.6-8.8-.4-13.1" />
                  <path className="todo-check" pathLength={1} d="M5.6 10.4 8.7 13.7 16.4 4.6" />
                </svg>
                <span className="todo-text min-w-0 font-hand text-[16px] [overflow-wrap:anywhere]">{t.text}</span>
              </button>
              <button type="button" onClick={() => remove(t.id)} aria-label={`Remove "${t.text}"`} className="todo-remove pressable grid h-[var(--note-line)] w-6 shrink-0 place-items-center">
                <IconClose className="size-3.5" />
              </button>
            </li>
          ))}
        </ul>
      </div>
    </section>
  )
}
