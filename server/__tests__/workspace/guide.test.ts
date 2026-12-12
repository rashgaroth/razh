import { expect, test } from 'bun:test'
import { createGuideWriter, guidePrompt, summary, unfence } from '../../workspace/guide'
import { fixture } from './fixture'

test('unfence strips a fence around the whole reply only', () => {
  expect(unfence('```markdown\n# Zeta\n\nText\n```')).toBe('# Zeta\n\nText\n')
  expect(unfence('# Zeta\n\n```ts\nx\n```')).toBe('# Zeta\n\n```ts\nx\n```\n')
})

test('the writer runs one workspace at a time and records failures', async () => {
  const { workspaces, ws, web } = fixture()
  const other = workspaces.create({ name: 'Mager', folders: [web], groups: [], autoRun: false })
  const calls: string[] = []
  let running = 0
  const writer = createGuideWriter(workspaces, async (prompt, cwd, folders) => {
    expect(++running).toBe(1)
    calls.push(cwd)
    await Bun.sleep(5)
    running--
    if (folders.length === 1) throw new Error('No access.')
    return `# Guide\n${prompt.split('\n')[0]}`
  })
  const a = writer.generate(ws.id)
  const b = writer.generate(other.id)
  expect(workspaces.get(ws.id)!.guideState).toBe('generating')
  await Promise.all([a, b])
  expect(calls).toEqual([workspaces.dir(ws.id), workspaces.dir(other.id)])
  expect(workspaces.readGuide(ws.id)).toBe(`# Guide\n${guidePrompt('Zeta', []).split('\n')[0]}\n`)
  expect(workspaces.get(other.id)).toMatchObject({ guideState: 'error', guideError: 'No access.' })
})

test('summary takes the first prose paragraph as plain text and cuts it at a word', () => {
  expect(summary('# Zeta\n\nWorkspace for the **Zeta** [wedding](https://x) planner.\n\n## Projects')).toBe('Workspace for the Zeta wedding planner.')
  expect(summary('# Only headings\n\n- a list\n\n| table |')).toBe('')
  const long = summary(`# X\n\n${'word '.repeat(60)}`)
  expect(long.length).toBeLessThanOrEqual(161)
  expect(long.endsWith('word…')).toBe(true)
})

test('a guide left generating by a stopped RAZH is marked failed on start', () => {
  const { workspaces, ws } = fixture()
  workspaces.setGuideState(ws.id, 'generating')
  createGuideWriter(workspaces, async () => '')
  expect(workspaces.get(ws.id)).toMatchObject({ guideState: 'error' })
})
