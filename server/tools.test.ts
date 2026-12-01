import { expect, test } from 'bun:test'
import { mkdir, mkdtemp, symlink, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { mcpPlaces, parseFrontmatter, redact, removeSkill, scanSkills, skillFile } from './tools'

test('parseFrontmatter reads scalars, quotes, lists, flow lists, booleans and blocks', () => {
  const { meta, body } = parseFrontmatter(
    [
      '---',
      'name: impeccable',
      'description: "Use it: for UI"',
      'user-invocable: true',
      'allowed-tools:',
      '  - Bash(npx impeccable *)',
      "  - 'Read'",
      'tags: [a, "b"]',
      'long: >',
      '  folded',
      '  text',
      '---',
      '# Body',
    ].join('\n'),
  )
  expect(meta).toEqual({
    name: 'impeccable',
    description: 'Use it: for UI',
    'user-invocable': true,
    'allowed-tools': ['Bash(npx impeccable *)', 'Read'],
    tags: ['a', 'b'],
    long: 'folded text',
  })
  expect(body).toBe('# Body')
  expect(parseFrontmatter('no frontmatter').meta).toEqual({})
})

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

test('scanSkills finds user, project, enabled plugin and Codex skills; only listed files are readable', async () => {
  const home = await mkdtemp(join(tmpdir(), 'skills-home-'))
  const cwd = await mkdtemp(join(tmpdir(), 'skills-proj-'))
  const skill = async (dir: string, name: string) => {
    await mkdir(dir, { recursive: true })
    await writeFile(join(dir, 'SKILL.md'), `---\nname: ${name}\ndescription: ${name} skill\n---\nbody`)
  }
  await skill(join(home, '.claude/skills/alpha'), 'alpha')
  await skill(join(cwd, '.claude/skills/beta'), 'beta')
  await skill(join(home, '.codex/skills/gamma'), 'gamma')
  const plugin = join(home, 'plugins/p1')
  await skill(join(plugin, 'skills/delta'), 'delta')
  await skill(join(home, 'plugins/off/skills/epsilon'), 'epsilon')
  await mkdir(join(home, '.claude/plugins'), { recursive: true })
  await writeFile(join(home, '.claude/settings.json'), JSON.stringify({ enabledPlugins: { 'p1@m': true, 'off@m': false } }))
  await writeFile(
    join(home, '.claude/plugins/installed_plugins.json'),
    JSON.stringify({ plugins: { 'p1@m': [{ scope: 'user', installPath: plugin }], 'off@m': [{ scope: 'user', installPath: join(home, 'plugins/off') }] } }),
  )

  const found = await scanSkills({ cwd, home })
  expect(found.map((s) => `${s.source}:${s.name}`).sort()).toEqual(['codex:gamma', 'plugin:p1:delta', 'project:beta', 'user:alpha'])
  expect(await skillFile(found[0].path)).toContain('body')
  expect(await skillFile(join(home, '.claude/settings.json'))).toBeUndefined()
})

test('removeSkill unlinks a linked skill, trashes a real one, and refuses unlisted paths', async () => {
  const home = await mkdtemp(join(tmpdir(), 'razh-rm-'))
  const shared = join(home, '.agents', 'skills', 'shared')
  await mkdir(shared, { recursive: true })
  await writeFile(join(shared, 'SKILL.md'), '---\nname: shared\n---\n')
  await mkdir(join(home, '.claude', 'skills', 'own'), { recursive: true })
  await writeFile(join(home, '.claude', 'skills', 'own', 'SKILL.md'), '---\nname: own\n---\n')
  await symlink(shared, join(home, '.claude', 'skills', 'shared'))

  const skills = await scanSkills({ home })
  const linked = skills.find((s) => s.name === 'shared')!
  const own = skills.find((s) => s.name === 'own')!
  expect(linked.linked).toBe(true)
  expect(own.linked).toBeUndefined()

  await removeSkill(linked.path, { home })
  expect(existsSync(join(home, '.claude', 'skills', 'shared'))).toBe(false)
  expect(existsSync(join(shared, 'SKILL.md'))).toBe(true)

  await removeSkill(own.path, { home })
  expect(existsSync(join(home, '.claude', 'skills', 'own'))).toBe(false)
  expect(existsSync(join(home, '.Trash', 'own', 'SKILL.md'))).toBe(true)

  await expect(removeSkill(own.path, { home })).rejects.toThrow('Not a listed skill.')
  await expect(removeSkill(join(home, 'elsewhere', 'SKILL.md'), { home })).rejects.toThrow('Not a listed skill.')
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
