import { expect, test } from 'bun:test'
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { mcpPlaces, redact } from '../../tools/mcp'

test('redact keeps what runs and where, and only the names of env vars and headers', () => {
  expect(redact({ type: 'stdio', command: 'npx', args: ['-y', 'x'], env: { TOKEN: 'secret' } })).toEqual({
    type: 'stdio',
    command: 'npx',
    args: ['-y', 'x'],
    url: undefined,
    envKeys: ['TOKEN'],
    headerKeys: [],
  })
  const http = redact({ type: 'http', url: 'https://x.dev/mcp', headers: { Authorization: 'Bearer secret' } })
  expect(JSON.stringify(http)).not.toContain('secret')
  expect(http.headerKeys).toEqual(['Authorization'])
})

test('redact masks secrets carried in args and URLs', () => {
  const token = 'lzw_a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6'
  const view = redact({
    command: 'npx',
    args: [
      'mcp-remote',
      'https://www.lazyweb.com/mcp',
      '--header',
      `Authorization: Bearer ${token}`,
      '--api-key',
      'plain-key',
      '--token=abc',
      'API_TOKEN=xyz',
      'https://user:pw@db.host/x?apikey=k&mode=ro',
      token,
      '/Users/me/very/long/path/that/is/not/a/token/at/all',
      'Bearer inline',
    ],
    url: 'https://mcp.x.dev/sse?token=t0k3n&team=1',
  })
  const out = JSON.stringify(view)
  for (const secret of [token, 'plain-key', 'abc', 'xyz', 'pw', 'apikey=k', 't0k3n', 'inline']) expect(out).not.toContain(secret)
  expect(view.args).toEqual([
    'mcp-remote',
    'https://www.lazyweb.com/mcp',
    '--header',
    'Authorization: •••',
    '--api-key',
    '•••',
    '--token=•••',
    'API_TOKEN=•••',
    'https://•••@db.host/x?apikey=•••&mode=ro',
    '•••',
    '/Users/me/very/long/path/that/is/not/a/token/at/all',
    'Bearer •••',
  ])
  expect(view.url).toBe('https://mcp.x.dev/sse?token=•••&team=1')
})

test('mcpPlaces finds a server in user, local and .mcp.json entries', async () => {
  const home = await mkdtemp(join(tmpdir(), 'razh-places-'))
  const proj = join(home, 'proj')
  await mkdir(proj)
  await writeFile(join(proj, '.mcp.json'), JSON.stringify({ mcpServers: { canva: {} } }))
  await writeFile(
    join(home, '.claude.json'),
    JSON.stringify({ mcpServers: { canva: {}, retroz: {} }, projects: { [proj]: { mcpServers: { canva: {} } }, '/gone': {} } }),
  )
  const places = await mcpPlaces(home)
  expect(places.get('canva')).toEqual([
    { scope: 'user', cwd: home },
    { scope: 'local', cwd: proj },
    { scope: 'project', cwd: proj },
  ])
  expect(places.get('retroz')).toEqual([{ scope: 'user', cwd: home }])
})
