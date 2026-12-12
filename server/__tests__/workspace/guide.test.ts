import { expect, test } from 'bun:test'
import { createGuideWriter, guidePrompt, unfence } from '../../workspace/guide'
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
