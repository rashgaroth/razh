/**
 * Reads an AskUserQuestion call and its tool result from a transcript into
 * what the chat view shows: each question, its options, and what was picked.
 */
export type AskOption = { label: string; description: string; picked: boolean }
export type AskQuestion = { header: string; question: string; multiSelect: boolean; options: AskOption[]; custom?: string }
export type AskStatus = 'answered' | 'skipped' | 'unanswered' | 'pending'
export type AskRecord = { status: AskStatus; questions: AskQuestion[] }

/**
 * `"question"="answer"` pairs, as the CLI writes them into the tool result. Quotes inside a
 * question or answer are not escaped, so each answer is cut between known question starts.
 */
function answersOf(result: string, questions: string[]) {
  const out = new Map<string, string>()
  const starts = questions
    .map((q) => ({ q, at: result.indexOf(`"${q}"="`) }))
    .filter((s) => s.at >= 0)
    .sort((a, b) => a.at - b.at)
  starts.forEach((s, i) => {
    const from = s.at + s.q.length + 4
    const next = starts[i + 1]
    // An answer ends at the last quote before the next pair, or before the closing sentence.
    const to = next ? result.lastIndexOf('"', next.at - 1) : result.lastIndexOf('"')
    if (to >= from) out.set(s.q, result.slice(from, to))
  })
  return out
}

export function askRecord(input: Record<string, unknown>, result?: { content: string; is_error: boolean }): AskRecord {
  const raw = Array.isArray(input.questions) ? (input.questions as Record<string, unknown>[]) : []
  const answers =
    result && !result.is_error ? answersOf(result.content, raw.map((q) => String(q.question ?? ''))) : new Map<string, string>()

  const questions = raw.map((q): AskQuestion => {
    const answer = answers.get(String(q.question)) ?? ''
    const options = (Array.isArray(q.options) ? q.options : []).map((o: Record<string, unknown>) => ({
      label: String(o.label ?? ''),
      description: String(o.description ?? ''),
    }))
    // Several picks are comma-joined; whatever matches no option label was typed by the user.
    const parts = answer ? answer.split(', ') : []
    const labels = new Set(options.map((o) => o.label))
    const picked = new Set(parts.filter((p) => labels.has(p)))
    const typed = picked.size === 0 ? answer : parts.filter((p) => !labels.has(p)).join(', ')
    return {
      header: String(q.header ?? ''),
      question: String(q.question ?? ''),
      multiSelect: !!q.multiSelect,
      options: options.map((o) => ({ ...o, picked: picked.has(o.label) })),
      custom: typed || undefined,
    }
  })

  let status: AskStatus = 'pending'
  if (result) {
    if (!result.is_error && answers.size > 0) status = 'answered'
    // "Skip" in this app says so; an interrupt or a terminal rejection ends it some other way.
    else if (/dismissed/i.test(result.content)) status = 'skipped'
    else status = 'unanswered'
  }
  return { status, questions }
}
