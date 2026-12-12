import { expect, test } from 'bun:test'
import type { SDKUserMessage } from '@anthropic-ai/claude-agent-sdk'
import { BATCH_DELAY_MS, createPipeline } from '../../inbox/pipeline'
import { createSimulatedSource } from '../../inbox/source'
import { fixture } from '../workspace/fixture'

test('simulated messages land in their workspace, wait for the batch, and one pass sorts them with their images', async () => {
  const f = fixture()
  const other = f.workspaces.create({ name: 'Other', folders: [f.web], groups: [], autoRun: false })
  const source = createSimulatedSource()
  let clock = 1_000_000
  const asked: SDKUserMessage[] = []
  const pipeline = createPipeline({
    ...f,
    sources: [source],
    enqueue: () => {},
    notify: () => {},
    now: () => clock,
    classify: async (msg) => {
      asked.push(msg)
      return JSON.stringify({ actions: [{ type: 'task', messages: ['m1', 'm2'], title: 'Checkout button broken', body: 'Screenshot shows a 500', agent: null }] })
    },
  })
  const stop = await pipeline.start()
  const png = new Uint8Array([137, 80, 78, 71])
  source.send({ chatId: f.ws.id, sender: 'Rina', text: 'Checkout broken', images: [{ mediaType: 'image/png', data: png }], at: clock })
  source.send({ chatId: f.ws.id, sender: 'Budi', text: 'Same here, checkout gives an error', images: [], at: clock })
  // A WhatsApp group the workspace listens to, and one nobody does.
  pipeline.receive({ source: 'whatsapp', chatId: '123@g.us', sender: 'Sari', text: 'Hi all', images: [], at: clock + 1 })
  pipeline.receive({ source: 'whatsapp', chatId: '999@g.us', sender: 'X', text: 'spam', images: [], at: clock })
  expect(f.inbox.list(f.ws.id).length).toBe(3)
  expect(f.inbox.list(other.id).length).toBe(0)

  await pipeline.drain()
  expect(asked.length).toBe(0)
  clock += BATCH_DELAY_MS
  await pipeline.drain()
  expect(asked.length).toBe(1)
  const content = asked[0]!.message.content as { type: string; text?: string }[]
  expect(content.map((c) => c.type)).toEqual(['text', 'text', 'image'])
  expect(content[1]!.text).toBe('Image from m1:')

  const [task] = f.items.list(f.ws.id)
  expect(task).toMatchObject({ title: 'Checkout button broken', assignee: 'dwi', reports: 2 })
  // The model left m3 out: it is marked for another look rather than lost.
  const sari = f.inbox.list(f.ws.id).find((m) => m.sender === 'Sari')!
  expect(sari.state).toBe('error')
  f.inbox.retry(f.ws.id)
  expect(f.inbox.get(sari.id)!.state).toBe('pending')
  await stop()
})

test('a failed pass marks its batch for retry instead of dropping it', async () => {
  const f = fixture()
  const pipeline = createPipeline({
    ...f,
    sources: [],
    enqueue: () => {},
    notify: () => {},
    classify: async () => {
      throw new Error('API down')
    },
  })
  const m = f.inbox.add(f.ws.id, { source: 'simulated', chatId: f.ws.id, sender: 'A', text: 'x', images: [], at: 0 })
  const err = console.error
  console.error = () => {}
  await pipeline.processNow(f.ws.id)
  console.error = err
  expect(f.inbox.get(m.id)!.state).toBe('error')
})

test('sort now during another pass runs once that pass ends', async () => {
  const f = fixture()
  const other = f.workspaces.create({ name: 'Other', folders: [f.app], groups: [], autoRun: false })
  let release = () => {}
  const sorted: string[] = []
  const pipeline = createPipeline({
    ...f,
    sources: [],
    enqueue: () => {},
    notify: () => {},
    // Nothing is due by age, so only the asks sort.
    now: () => 0,
    classify: async (msg) => {
      sorted.push(JSON.stringify(msg.message.content).includes('zz-two') ? 'other' : 'first')
      if (sorted.length === 1) await new Promise<void>((r) => (release = r))
      return '{"actions":[]}'
    },
  })
  f.inbox.add(f.ws.id, { source: 'simulated', chatId: f.ws.id, sender: 'A', text: 'one', images: [], at: 0 })
  f.inbox.add(other.id, { source: 'simulated', chatId: other.id, sender: 'B', text: 'zz-two', images: [], at: 0 })
  const first = pipeline.processNow(f.ws.id)
  await Bun.sleep(0)
  await pipeline.processNow(other.id)
  release()
  await first
  expect(sorted).toEqual(['first', 'other'])
})

test('a pass whose images the API refuses sorts again from the text alone', async () => {
  const f = fixture()
  const sent: number[] = []
  const pipeline = createPipeline({
    ...f,
    sources: [],
    enqueue: () => {},
    notify: () => {},
    classify: async (msg) => {
      const content = msg.message.content as { type: string }[]
      sent.push(content.filter((b) => b.type === 'image').length)
      if (content.some((b) => b.type === 'image')) throw new Error('image exceeds 8000 pixels')
      return JSON.stringify({ actions: [{ type: 'note', messages: ['m1'], title: 'Huge screenshot', body: 'x' }] })
    },
  })
  const m = f.inbox.add(f.ws.id, { source: 'simulated', chatId: f.ws.id, sender: 'A', text: 'see this', images: [{ mediaType: 'image/png', data: new Uint8Array([137, 80, 78, 71]) }], at: 0 })
  const err = console.error
  console.error = () => {}
  await pipeline.processNow(f.ws.id)
  console.error = err
  expect(sent).toEqual([1, 0])
  expect(f.inbox.get(m.id)!.state).not.toBe('error')
})
