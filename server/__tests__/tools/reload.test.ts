import { expect, test } from 'bun:test'
import type { Query } from '@anthropic-ai/claude-agent-sdk'
import { BusyError, reloadTools } from '../../tools/reload'

function fakeRun(opts: { busy?: boolean; remote?: boolean; cliBusy?: boolean } = {}) {
  const calls: string[] = []
  const q = {
    reloadPlugins: async (o: { refuseIfBusy?: boolean }) => {
      calls.push(`plugins:${o.refuseIfBusy}`)
      if (opts.cliBusy) throw Object.assign(new Error('busy'), { errorCode: 'reload_plugins_busy' })
      return { mcpServers: [{ name: 'ok', status: 'connected' }, { name: 'broken', status: 'failed' }] }
    },
    reloadSkills: async () => {
      calls.push('skills')
      return { skills: [] }
    },
    reconnectMcpServer: async (name: string) => {
      calls.push(`reconnect:${name}`)
    },
  }
  const run = { q: q as unknown as Query, busy: !!opts.busy, remote: !!opts.remote, stop: () => calls.push('stop') }
  return { run, calls }
}

test('an idle run ends, so its next message starts a CLI that reads everything again', async () => {
  const { run, calls } = fakeRun()
  expect(await reloadTools('/tmp', run)).toBe('fresh')
  expect(calls).toEqual(['stop'])
})

test('a run under Remote Control reloads in place and reconnects only the servers that failed', async () => {
  const { run, calls } = fakeRun({ remote: true })
  expect(await reloadTools('/tmp', run)).toBe('in-place')
  expect(calls).toEqual(['plugins:true', 'skills', 'reconnect:broken'])
})

test('a run in a turn is left alone', async () => {
  const busy = fakeRun({ busy: true })
  await expect(reloadTools('/tmp', busy.run)).rejects.toBeInstanceOf(BusyError)
  expect(busy.calls).toEqual([])
  // A turn sent from the phone is only known to the CLI.
  const phone = fakeRun({ remote: true, cliBusy: true })
  await expect(reloadTools('/tmp', phone.run)).rejects.toBeInstanceOf(BusyError)
  expect(phone.calls).toEqual(['plugins:true'])
})

test('without a live run only the cached lists drop', async () => {
  expect(await reloadTools('/tmp')).toBe('fresh')
})
