import { afterAll, expect, test } from 'bun:test'
import { mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parseFailedLog, parseGithubRemote, run, runAction } from '../../git/actions'
import { git } from '../../git/repo'

test('reads owner/name from GitHub remotes only', () => {
  expect(parseGithubRemote('git@github.com:native-productions/mager-be.git')).toBe('native-productions/mager-be')
  expect(parseGithubRemote('https://github.com/rashgaroth/razh')).toBe('rashgaroth/razh')
  expect(parseGithubRemote('https://token@github.com/o/r.js.git\n')).toBe('o/r.js')
  expect(parseGithubRemote('ssh://git@github.com/o/r.git')).toBe('o/r')
  expect(parseGithubRemote('git@gitlab.com:o/r.git')).toBeNull()
  expect(parseGithubRemote('')).toBeNull()
})

test('groups a failed log by job and step, without timestamps, colors or group markers', () => {
  const log = [
    'Deploy (devel)\tDeploy\t﻿2026-10-29T04:21:06.9172197Z ##[group]Run bunx deploy',
    'Deploy (devel)\tDeploy\t2026-10-29T04:21:06.9172619Z \x1b[36;1mbunx deploy\x1b[0m',
    'Deploy (devel)\tDeploy\t2026-10-29T04:21:09.0000000Z ##[error]Process completed with exit code 1.',
    'Test\tRun tests\t2026-10-29T04:21:10.0000000Z 1 failing',
    'not a log line',
  ].join('\n')
  expect(parseFailedLog(log)).toEqual([
    { job: 'Deploy (devel)', step: 'Deploy', lines: ['Run bunx deploy', 'bunx deploy', 'error: Process completed with exit code 1.'], cut: 0 },
    { job: 'Test', step: 'Run tests', lines: ['1 failing'], cut: 0 },
  ])
  expect(parseFailedLog(log, 1)[0]).toMatchObject({ lines: ['error: Process completed with exit code 1.'], cut: 2 })
})

test('refuses bad run ids and actions, and repos without a GitHub remote', async () => {
  const repo = realpathSync(mkdtempSync(join(tmpdir(), 'razh-actions-')))
  afterAll(() => rmSync(repo, { recursive: true, force: true }))
  await git(['init', '-q', repo], repo, { write: true })
  await expect(runAction(repo, '123', 'delete')).rejects.toThrow('Unknown action')
  await expect(runAction(repo, '12; rm', 'cancel')).rejects.toThrow('Invalid run')
  await expect(run(repo, '123')).rejects.toThrow('Not a GitHub repository')
})
