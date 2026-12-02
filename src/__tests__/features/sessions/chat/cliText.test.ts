import { expect, test } from 'bun:test'
import { cliText } from '@/features/sessions/chat/cliText'

test('cliText turns CLI markup into drawable parts', () => {
  expect(cliText('<command-name>/clear</command-name>\n  <command-message>clear</command-message>\n  <command-args></command-args>')).toEqual({
    kind: 'command',
    name: '/clear',
    args: '',
  })
  expect(cliText('<command-message>review</command-message>\n<command-args>src/</command-args>')).toEqual({ kind: 'command', name: '/review', args: 'src/' })
  expect(cliText('<bash-input>ls -la</bash-input>')).toEqual({ kind: 'command', name: '!', args: 'ls -la' })
  expect(cliText('<local-command-stdout>\x1b[1mSet model\x1b[22m to opus</local-command-stdout>')).toEqual({ kind: 'output', text: 'Set model to opus', error: false })
  expect(cliText('<bash-stdout></bash-stdout><bash-stderr>boom</bash-stderr>')).toEqual({ kind: 'output', text: 'boom', error: true })
  expect(cliText('<local-command-stdout></local-command-stdout>')).toBeNull()
  expect(cliText('<local-command-caveat>Caveat: ignore</local-command-caveat>')).toBeNull()
  expect(cliText('<task-notification><task-id>a</task-id><summary>Build finished</summary></task-notification>')).toEqual({ kind: 'note', text: 'Build finished' })
  expect(cliText('fix this\n\n<system-reminder>hidden</system-reminder>')).toEqual({ kind: 'text', text: 'fix this' })
  expect(cliText('<div>pasted html</div>')).toEqual({ kind: 'text', text: '<div>pasted html</div>' })
})
