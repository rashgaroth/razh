import { expect, test } from 'bun:test'
import { nameOf, serverGroups, type Server } from '@/features/sessions/support/tools/servers'

const server = (name: string, status: Server['status']): Server => ({ name, status, tools: [] })

test('a connector or plugin name sets its source apart', () => {
  expect(nameOf(server('claude.ai Gmail', 'connected'))).toEqual({ name: 'Gmail', from: 'claude.ai' })
  expect(nameOf(server('plugin:design:figma', 'needs-auth'))).toEqual({ name: 'figma', from: 'plugin design' })
  expect(nameOf(server('plugin:apify:apify', 'connected'))).toEqual({ name: 'apify', from: 'plugin' })
  expect(nameOf(server('context7', 'connected'))).toEqual({ name: 'context7' })
})

test('servers needing the user come first, each group alphabetical, and the filter narrows them', () => {
  const list = [server('retroz', 'connected'), server('mager', 'needs-auth'), server('claude.ai Gmail', 'connected'), server('broken', 'failed')]
  expect(serverGroups(list).map((g) => [g.label, g.items.map((s) => s.name)])).toEqual([
    ['Needs sign-in', ['mager']],
    ['Failed', ['broken']],
    ['Connected', ['claude.ai Gmail', 'retroz']],
  ])
  expect(serverGroups(list, 'GMAIL').map((g) => g.items.map((s) => s.name))).toEqual([['claude.ai Gmail']])
})
