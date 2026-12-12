import { expect, test } from 'bun:test'
import { pastedBlock, splitPasted } from '../../codex/pasted'
import { toMessage } from '../../codex/threads'

const paste = (name: string, data: string) => ({ kind: 'text' as const, name, mediaType: 'text/plain', data })

test('pasted blocks round-trip off the front of a prompt', () => {
  const prompt = [pastedBlock(paste('Pasted text 1', 'a\n\nb')), pastedBlock(paste('say "hi"', 'c')), 'what broke?'].join('\n\n')
  expect(splitPasted(prompt)).toEqual({
    pasted: [
      { title: 'Pasted text 1', text: 'a\n\nb' },
      { title: "say 'hi'", text: 'c' },
    ],
    rest: 'what broke?',
  })
  // A tag later in the text is the user's own words, not a paste.
  expect(splitPasted('look: <pasted_text name="x">\ny\n</pasted_text>').pasted).toEqual([])
})

test('a codex user message with a paste maps to a document chip before the text', () => {
  const text = `${pastedBlock(paste('Pasted text 1', 'log'))}\n\nwhy?`
  expect(toMessage({ id: 'u1', type: 'userMessage', content: [{ type: 'text', text }] })?.content).toEqual([
    { type: 'document', title: 'Pasted text 1', mediaType: 'text/plain', text: 'log' },
    { type: 'text', text: 'why?' },
  ])
})
