import { expect, test } from 'bun:test'
import { askRecord } from '@/features/sessions/prompts/askRecord'

const input = {
  questions: [
    { question: 'Which color do you prefer?', header: 'Color', multiSelect: false, options: [{ label: 'Red', description: 'Warm' }, { label: 'Blue', description: 'Cool' }] },
    { question: 'Which toppings?', header: 'Toppings', multiSelect: true, options: [{ label: 'Cheese', description: '' }, { label: 'Olives', description: '' }, { label: 'Basil', description: '' }] },
  ],
}

test('askRecord reads picks, typed answers and status', () => {
  const answered = askRecord(input, {
    is_error: false,
    content: 'Your questions have been answered: "Which color do you prefer?"="Green", "Which toppings?"="Cheese, Basil, Ham". You can now continue.',
  })
  expect(answered.status).toBe('answered')
  expect(answered.questions[0].options.map((o) => o.picked)).toEqual([false, false])
  expect(answered.questions[0].custom).toBe('Green')
  expect(answered.questions[1].options.map((o) => o.picked)).toEqual([true, false, true])
  expect(answered.questions[1].custom).toBe('Ham')

  expect(askRecord(input).status).toBe('pending')
  expect(askRecord(input, { is_error: true, content: 'The user dismissed the question without answering.' }).status).toBe('skipped')
  expect(askRecord(input, { is_error: true, content: "The user doesn't want to proceed with this tool use." }).status).toBe('unanswered')
})

test('askRecord reads answers when a question holds unescaped quotes', () => {
  const quoted = {
    questions: [
      { question: 'In the "All projects" view, what does Disable do?', header: 'Disable', options: [{ label: 'Per project (Recommended)', description: '' }, { label: 'Every project', description: '' }] },
      { question: 'Show Codex too?', header: 'Codex', options: [{ label: 'Claude only', description: '' }, { label: 'Claude + Codex', description: '' }] },
    ],
  }
  const r = askRecord(quoted, {
    is_error: false,
    content: 'Your questions have been answered: "In the "All projects" view, what does Disable do?"="Per project (Recommended)", "Show Codex too?"="Claude + Codex". You can now continue with these answers in mind.',
  })
  expect(r.questions[0].options.map((o) => o.picked)).toEqual([true, false])
  expect(r.questions[0].custom).toBeUndefined()
  expect(r.questions[1].options.map((o) => o.picked)).toEqual([false, true])
})
