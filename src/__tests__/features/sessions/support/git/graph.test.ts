import { expect, test } from 'bun:test'
import { layoutGraph } from '@/features/sessions/support/git/graph'

const c = (sha: string, ...parents: string[]) => ({ sha, parents })
/** Compact view: column of each dot and every line as `from>to` (hot lines with `*`). */
const view = (rows: ReturnType<typeof layoutGraph>) =>
  rows.map((r) => ({
    col: r.col,
    top: r.top.map((l) => `${l.from}>${l.to}${l.hot ? '*' : ''}`).join(' '),
    bottom: r.bottom.map((l) => `${l.from}>${l.to}${l.hot ? '*' : ''}`).join(' '),
  }))

test('linear history stays in one hot column', () => {
  expect(view(layoutGraph([c('c', 'b'), c('b', 'a'), c('a')], 'c'))).toEqual([
    { col: 0, top: '', bottom: '0>0*' },
    { col: 0, top: '0>0*', bottom: '0>0*' },
    { col: 0, top: '0>0*', bottom: '' },
  ])
})

test('a merged branch opens a second lane and closes into its base', () => {
  // m merges f into main; f and b both come from a.
  const rows = layoutGraph([c('m', 'b', 'f'), c('f', 'a'), c('b', 'a'), c('a')], 'm')
  expect(view(rows)).toEqual([
    { col: 0, top: '', bottom: '0>0* 0>1' },
    { col: 1, top: '0>0* 1>1', bottom: '0>0* 1>1' },
    { col: 0, top: '0>0* 1>1', bottom: '1>1 0>0*' },
    { col: 0, top: '0>0* 1>0', bottom: '' },
  ])
  expect(rows.map((r) => r.width)).toEqual([2, 2, 2, 2])
})

test('an unmerged branch tip takes a free column and joins its parent', () => {
  // x is a side branch off a; HEAD is main at b.
  const rows = layoutGraph([c('x', 'a'), c('b', 'a'), c('a')], 'b')
  expect(view(rows)).toEqual([
    { col: 0, top: '', bottom: '0>0' },
    { col: 1, top: '0>0', bottom: '0>0 1>1*' },
    { col: 0, top: '0>0 1>0*', bottom: '' },
  ])
})

test('an octopus merge opens one lane per extra parent', () => {
  const rows = layoutGraph([c('m', 'a', 'b', 'd'), c('d'), c('b'), c('a')], 'm')
  expect(view(rows)[0]).toEqual({ col: 0, top: '', bottom: '0>0* 0>1 0>2' })
  expect(rows.map((r) => r.col)).toEqual([0, 2, 1, 0])
})
