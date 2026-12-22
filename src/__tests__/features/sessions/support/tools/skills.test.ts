import { expect, test } from 'bun:test'
import { skillOf } from '@/features/sessions/support/tools/skills'

test("the CLI's source tail moves out of the description", () => {
  expect(skillOf({ name: 'brew', description: 'Summarize logs. (user)' })).toEqual({ name: 'brew', description: 'Summarize logs.', from: 'user' })
  expect(skillOf({ name: 'p', description: '(project)' })).toEqual({ name: 'p', description: undefined, from: 'project' })
  expect(skillOf({ name: 'x', description: 'Uses (user) data inline.' })).toEqual({ name: 'x', description: 'Uses (user) data inline.' })
})
