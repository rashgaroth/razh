import { expect, test } from 'bun:test'
import { outputsIn, sessionOutputs } from '@/features/sessions/media/outputs'
import type { HistoryMessage } from '@/lib/types'

const paths = (text: string, cwd?: string) => outputsIn(text, cwd).map((o) => `${o.kind}:${o.path}`)

test('finds absolute, home, relative and remote media in prose', () => {
  expect(
    paths('Saved to /tmp/out/clip.mp4. Cover at ~/Desktop/cover.png, song `audio/theme song.mp3` and https://x.dev/a.pdf', '/repo'),
  ).toEqual(['video:/tmp/out/clip.mp4', 'image:~/Desktop/cover.png', 'audio:/repo/audio/theme song.mp3', 'pdf:https://x.dev/a.pdf'])
})

test('resolves relative paths and links against the session folder', () => {
  expect(paths('See [the chart](./docs/../out/chart.svg) and public/logo.webp', '/repo')).toEqual([
    'image:/repo/out/chart.svg',
    'image:/repo/public/logo.webp',
  ])
  // No folder: a relative name is not a file we can find.
  expect(paths('made logo.png')).toEqual([])
})

test('bare names follow the last folder named before them', () => {
  expect(paths('Screenshots in `/tmp/s/`: `a.png`, `b.png`. Also ~/shots/ (c.png) then /repo/x/y.png', '/repo')).toEqual([
    'image:/tmp/s/a.png',
    'image:/tmp/s/b.png',
    'image:~/shots/c.png',
    'image:/repo/x/y.png',
  ])
  // A name with its own folder still resolves against the session.
  expect(paths('In /tmp/s/ see out/d.png', '/repo')).toEqual(['image:/repo/out/d.png'])
})

test('skips Markdown images, non-media files, other schemes and repeats', () => {
  expect(paths('![shot](/tmp/a.png) then /tmp/notes.txt and data:image/png;base64,xx.png and /tmp/b.gif /tmp/b.gif')).toEqual(['image:/tmp/b.gif'])
  expect(paths('file:///Users/d/x.jpg')).toEqual(['image:/Users/d/x.jpg'])
})

test('skips fenced code blocks, closed or still streaming', () => {
  const sql = "```sql\nINSERT INTO v (photos) VALUES (ARRAY['org/vendors/a1.jpg', '/tmp/in-code.png']);\n```"
  expect(paths(`${sql}\nRun it once. Preview at /tmp/after.png`, '/repo')).toEqual(['image:/tmp/after.png'])
  // A folder named inside a block does not claim the bare names after it.
  expect(paths('```\ncd /tmp/code/\n```\nSee `c.png`', '/repo')).toEqual(['image:/repo/c.png'])
  expect(paths('Before /tmp/a.gif\n~~~json\n{"src": "b/c.webp"', '/repo')).toEqual(['image:/tmp/a.gif'])
})

test('sessionOutputs: assistant text and Write calls, newest first, each once', () => {
  const messages: HistoryMessage[] = [
    { uuid: '1', type: 'user', content: [{ type: 'text', text: 'look at /tmp/mine.png' }] },
    { uuid: '2', type: 'assistant', content: [{ type: 'text', text: 'Here: /tmp/a.png' }] },
    { uuid: '3', type: 'assistant', content: [{ type: 'tool_use', id: 't', name: 'Write', input: { file_path: '/repo/logo.svg', content: '<svg/>' } }] },
    { uuid: '4', type: 'assistant', content: [{ type: 'text', text: 'Again /tmp/a.png, plus /tmp/b.mp3' }] },
  ]
  // Newest message first; inside it, the order it names them.
  expect(sessionOutputs(messages, '/repo').map((o) => o.path)).toEqual(['/tmp/a.png', '/tmp/b.mp3', '/repo/logo.svg'])
})
