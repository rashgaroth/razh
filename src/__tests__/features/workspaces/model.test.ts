import { describe, expect, test } from 'bun:test'
import { assigneeName, DWI, GROUPS, STATUS, type Agent, type Item, type ItemStatus } from '@/features/workspaces/model'

const item = (status: ItemStatus, assignee: string | null): Item => ({ status, assignee }) as Item

describe('task groups', () => {
  test('every status lands in exactly one group, whoever has the task', () => {
    for (const status of Object.keys(STATUS) as ItemStatus[]) {
      for (const assignee of [DWI, 'agent-1', null]) {
        const hits = GROUPS.filter((g) => g.has(item(status, assignee))).map((g) => g.key)
        expect({ status, assignee, hits }).toEqual({ status, assignee, hits: [expect.any(String)] })
      }
    }
  })

  test('an open task for Dwi needs Dwi; one for an agent is just open', () => {
    expect(GROUPS.find((g) => g.has(item('open', DWI)))?.key).toBe('you')
    expect(GROUPS.find((g) => g.has(item('open', 'agent-1')))?.key).toBe('open')
  })
})

test('assigneeName names Dwi, an agent, a removed agent and nobody', () => {
  const agents = [{ id: 'a1', name: 'Fullstack' }] as Agent[]
  expect(assigneeName(DWI, agents)).toBe('Dwi')
  expect(assigneeName('a1', agents)).toBe('Fullstack')
  expect(assigneeName(null, agents)).toBe('Nobody')
  expect(typeof assigneeName('gone', agents)).toBe('string')
})
