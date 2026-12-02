import { expect, test } from 'bun:test'
import { mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createLedger } from '../../core/ledger'

test('ledger seeds from modes files once, then keeps what it adds', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'nvp-ledger-'))
  const file = join(dir, 'driven.json')
  const modes = join(dir, 'modes.json')
  await writeFile(modes, JSON.stringify({ modes: { a: 'default', b: 'plan' }, afterPlan: {} }))

  const first = createLedger(file, [modes, join(dir, 'missing.json')])
  expect(first.has('a') && first.has('b')).toBe(true)
  first.add('c')

  // A later start reads its own file and ignores the seeds.
  await writeFile(modes, JSON.stringify({ modes: { z: 'default' } }))
  const again = createLedger(file, [modes])
  expect(['a', 'b', 'c'].every(again.has)).toBe(true)
  expect(again.has('z')).toBe(false)
})
