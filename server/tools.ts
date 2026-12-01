import { existsSync } from 'node:fs'
import { lstat, mkdir, readdir, readFile, rename, unlink } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { query, type McpServerStatus, type Query } from '@anthropic-ai/claude-agent-sdk'

/**
 * MCP servers and skills for the MCP & Skills page. Claude's servers come from
 * a probe session in the picked folder (or the live run of a session), which
 * is the only source that knows status, tools, plugins and claude.ai
 * connectors. Codex's come from `codex mcp list --json`. Skills are read from
 * disk. Env and header values never leave this module.
 */

const HOME = homedir()
const idle = (): AsyncIterable<never> => ({ [Symbol.asyncIterator]: () => ({ next: () => new Promise(() => {}) }) })

export type McpState = 'connected' | 'failed' | 'needs-auth' | 'pending' | 'disabled' | 'configured'
export type McpTool = { name: string; description?: string; readOnly?: boolean; destructive?: boolean }
export type McpConfigView = { type?: string; command?: string; args?: string[]; url?: string; envKeys: string[]; headerKeys: string[] }
export type McpServer = {
  provider: 'claude' | 'codex'
  name: string
  status: McpState
  /** user, project, local, plugin, claudeai, managed, … or codex. */
  scope: string
  plugin?: string
  error?: string
  version?: string
  tools: McpTool[]
  config: McpConfigView
}

const keys = (o: unknown) => (o && typeof o === 'object' && !Array.isArray(o) ? Object.keys(o) : [])
const str = (v: unknown) => (typeof v === 'string' && v ? v : undefined)

const HIDDEN = '•••'
const SECRET_NAME = /token|secret|password|passwd|api[-_]?key|auth|credential|bearer|cookie|session/i
/** Long runs of token characters with no path separator: keys, JWTs, hex secrets. */
const TOKEN_LIKE = /^[A-Za-z0-9_\-.+=]{24,}$/

function maskValue(v: string) {
  return v.replace(/\b(Bearer|Basic|Token)\s+\S+/gi, `$1 ${HIDDEN}`)
}

/** A URL without credentials or secret-looking query values. */
export function maskUrl(raw: string) {
  try {
    const u = new URL(raw)
    if (u.username || u.password) {
      u.username = HIDDEN
      u.password = ''
    }
    for (const k of [...u.searchParams.keys()]) if (SECRET_NAME.test(k)) u.searchParams.set(k, HIDDEN)
    return decodeURI(u.toString())
  } catch {
    return maskValue(raw)
  }
}

/**
 * Args with secrets taken out: header values, `--token x` / `--api-key=x`
 * style flags, `Bearer x`, credentials in URLs, and anything token-shaped.
 * Commands often carry a key inline (mcp-remote's `--header "Authorization: Bearer …"`).
 */
export function maskArgs(args: string[]) {
  return args.map((a, i) => {
    const prev = args[i - 1] ?? ''
    if (/^(--header|-H)$/.test(prev)) return a.includes(':') ? `${a.slice(0, a.indexOf(':'))}: ${HIDDEN}` : HIDDEN
    if (/^--?[\w-]+$/.test(prev) && SECRET_NAME.test(prev)) return HIDDEN
    const flag = /^(--?[\w-]+)=(.*)$/.exec(a)
    if (flag && SECRET_NAME.test(flag[1])) return `${flag[1]}=${HIDDEN}`
    const env = /^([A-Z][A-Z0-9_]*)=(.*)$/.exec(a)
    if (env && SECRET_NAME.test(env[1])) return `${env[1]}=${HIDDEN}`
    if (/^[a-z][\w+.-]*:\/\//i.test(a)) return maskUrl(a)
    if (TOKEN_LIKE.test(a) && !a.includes('/')) return HIDDEN
    return maskValue(a)
  })
}

/**
 * A server config as the page may see it: what runs or where it points, with
 * secrets masked, and only the names of env vars and headers. This is the
 * trust boundary; nothing else in a config reaches the browser.
 */
export function redact(config: unknown): McpConfigView {
  const c = (config ?? {}) as Record<string, unknown>
  const url = str(c.url)
  return {
    type: str(c.type),
    command: str(c.command),
    args: Array.isArray(c.args) ? maskArgs(c.args.filter((a): a is string => typeof a === 'string')) : undefined,
    url: url && maskUrl(url),
    envKeys: keys(c.env),
    headerKeys: keys(c.headers),
  }
}

function claudeView(s: McpServerStatus): McpServer {
  const plugin = s.name.startsWith('plugin:') ? s.name.split(':')[1] : undefined
  return {
    provider: 'claude',
    name: s.name,
    status: s.status,
    scope: plugin ? 'plugin' : (s.scope ?? s.source ?? 'unknown'),
    plugin,
    error: s.error,
    version: s.serverInfo?.version,
    tools: (s.tools ?? []).map((t) => ({
      name: t.name,
      description: t.description,
      readOnly: t.annotations?.readOnly,
      destructive: t.annotations?.destructive,
    })),
    config: redact(s.config),
  }
}

// ponytail: one probe per folder lives 2 minutes after its last use, so a page visit and its actions
// share one CLI start; a folder's servers changed outside the app show after that, or on Re-connect.
const PROBE_TTL = 2 * 60_000
const probes = new Map<string, { q: Query; timer?: ReturnType<typeof setTimeout> }>()

function probe(cwd: string) {
  let p = probes.get(cwd)
  if (!p) {
    p = { q: query({ prompt: idle(), options: { cwd } }) }
    probes.set(cwd, p)
  }
  clearTimeout(p.timer)
  const own = p
  p.timer = setTimeout(() => closeProbe(cwd, own.q), PROBE_TTL)
  return p.q
}

function closeProbe(cwd: string, only?: Query) {
  const p = probes.get(cwd)
  if (!p || (only && p.q !== only)) return
  clearTimeout(p.timer)
  p.q.close()
  probes.delete(cwd)
}

/** Status once servers stop connecting, or after 5 s with whatever is still pending (the page polls for the rest). */
async function settled(q: Query) {
  const end = Date.now() + 5_000
  for (;;) {
    const list = await q.mcpServerStatus()
    if (Date.now() > end || !list.some((s) => s.status === 'pending')) return list
    await Bun.sleep(400)
  }
}

/** Claude's servers in `cwd`, from a live run when the page is showing one, else from the folder's probe. */
export async function claudeMcp(cwd: string, live?: Query) {
  try {
    return (await settled(live ?? probe(cwd))).map(claudeView)
  } catch (err) {
    // A probe that died answers nothing more; the next call starts a fresh one.
    if (!live) closeProbe(cwd)
    throw err
  }
}

export type McpAction = 'reconnect' | 'enable' | 'disable'

/**
 * Re-connect or toggle a Claude server. Toggling persists per project, like
 * `/mcp` in the CLI. A live run gets it at once; the folder's probe is dropped
 * so the next list reads the new state.
 */
export async function claudeAction(cwd: string, name: string, action: McpAction, live?: Query) {
  const q = live ?? probe(cwd)
  if (action === 'reconnect') await q.reconnectMcpServer(name)
  else await q.toggleMcpServer(name, action === 'enable')
  if (live) closeProbe(cwd)
}

function closeAllProbes() {
  for (const cwd of [...probes.keys()]) closeProbe(cwd)
}

const BUNDLED_CLAUDE = join(import.meta.dir, '..', 'node_modules', '@anthropic-ai', `claude-agent-sdk-${process.platform}-${process.arch}`, 'claude')
const claudeBin = () => Bun.which('claude') ?? BUNDLED_CLAUDE

async function run(cmd: string[], cwd: string) {
  const p = Bun.spawn(cmd, { cwd, stdout: 'pipe', stderr: 'pipe' })
  const [out, err, code] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text(), p.exited])
  if (code !== 0) throw new Error(err.trim().split('\n').pop() || `${cmd[0]} exited with ${code}`)
  return out
}

/** Scopes the CLI can remove from; plugin servers and claude.ai connectors are managed where they come from. */
export const REMOVABLE = ['user', 'project', 'local'] as const

export async function removeMcp(provider: 'claude' | 'codex', name: string, scope: string, cwd: string) {
  if (provider === 'codex') {
    const bin = Bun.which('codex')
    if (!bin) throw new Error('Codex is not installed.')
    await run([bin, 'mcp', 'remove', name], cwd)
    return
  }
  if (!(REMOVABLE as readonly string[]).includes(scope)) throw new Error('This server is not removable here.')
  await run([claudeBin(), 'mcp', 'remove', name, '-s', scope], cwd)
  closeProbe(cwd)
}

export type McpPlace = { scope: (typeof REMOVABLE)[number]; cwd: string }

/**
 * Where Claude's config holds each server, by name: the user entry, each known
 * project's local entry in ~/.claude.json, and each known project's .mcp.json.
 */
export async function mcpPlaces(home = HOME) {
  const cfg = await readJson(join(home, '.claude.json'))
  const places = new Map<string, McpPlace[]>()
  const add = (servers: unknown, place: McpPlace) => {
    for (const name of keys(servers)) places.set(name, [...(places.get(name) ?? []), place])
  }
  add(cfg.mcpServers, { scope: 'user', cwd: home })
  const projects = (cfg.projects ?? {}) as Record<string, { mcpServers?: unknown } | undefined>
  await Promise.all(
    Object.entries(projects).map(async ([dir, p]) => {
      add(p?.mcpServers, { scope: 'local', cwd: dir })
      add((await readJson(join(dir, '.mcp.json'))).mcpServers, { scope: 'project', cwd: dir })
    }),
  )
  return places
}

/**
 * Removes a Claude server from every place it is configured. One at a time,
 * since each removal rewrites ~/.claude.json. Folders that no longer exist are
 * skipped; their stale entries do nothing.
 */
export async function removeMcpEverywhere(name: string) {
  const places = (await mcpPlaces()).get(name) ?? []
  const failed: string[] = []
  for (const p of places) {
    if (!existsSync(p.cwd)) continue
    try {
      await run([claudeBin(), 'mcp', 'remove', name, '-s', p.scope], p.cwd)
    } catch (err) {
      failed.push(`${p.scope} in ${p.cwd}: ${err instanceof Error ? err.message : String(err)}`)
    }
  }
  closeAllProbes()
  if (failed.length) throw new Error(`Could not remove it from ${failed.length === 1 ? 'one place' : `${failed.length} places`}. ${failed.join('; ')}`)
}

type CodexEntry = {
  name: string
  enabled?: boolean
  auth_status?: string
  transport?: { type?: string; command?: string; args?: string[]; url?: string; env?: unknown; env_vars?: unknown; http_headers?: unknown }
}

/** Codex's configured servers. Codex dials them per thread, so there is no live status, only configured or disabled. */
export async function codexMcp(): Promise<McpServer[]> {
  const bin = Bun.which('codex')
  if (!bin) return []
  const list = JSON.parse(await run([bin, 'mcp', 'list', '--json'], HOME)) as CodexEntry[]
  return list.map((s) => {
    const t = s.transport ?? {}
    const envVars = Array.isArray(t.env_vars) ? t.env_vars.filter((v): v is string => typeof v === 'string') : []
    return {
      provider: 'codex',
      name: s.name,
      status: s.enabled === false ? 'disabled' : s.auth_status === 'not_logged_in' ? 'needs-auth' : 'configured',
      scope: 'codex',
      tools: [],
      config: {
        ...redact({ type: t.type, command: t.command, args: t.args, url: t.url, env: t.env, headers: t.http_headers }),
        envKeys: [...new Set([...keys(t.env), ...envVars])],
      },
    }
  })
}

/* ---------------- Skills ---------------- */

export type Skill = {
  name: string
  description: string
  source: 'project' | 'user' | 'plugin' | 'codex'
  plugin?: string
  path: string
  argumentHint?: string
  allowedTools?: string[]
  userInvocable?: boolean
  /** The skill's folder is a symlink (often into ~/.agents/skills, shared with other agents). */
  linked?: boolean
}

type Meta = Record<string, string | string[] | boolean>

const unquote = (v: string) => (/^(["']).*\1$/.test(v) ? v.slice(1, -1) : v)

/** The small YAML subset SKILL.md frontmatter uses: scalars, quoted strings, `- item` lists, `|` and `>` blocks. */
export function parseFrontmatter(text: string): { meta: Meta; body: string } {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(text)
  if (!m) return { meta: {}, body: text }
  const meta: Meta = {}
  const lines = m[1].split(/\r?\n/)
  for (let i = 0; i < lines.length; i++) {
    const kv = /^([A-Za-z0-9_-]+):\s*(.*)$/.exec(lines[i])
    if (!kv) continue
    const [, key, raw] = kv
    const nested: string[] = []
    while (i + 1 < lines.length && (/^\s+\S/.test(lines[i + 1]) || lines[i + 1] === '')) nested.push(lines[++i])
    if (raw === '|' || raw === '>' || raw === '|-' || raw === '>-') {
      const block = nested.map((l) => l.trim())
      meta[key] = (raw.startsWith('|') ? block.join('\n') : block.join(' ')).trim()
    } else if (!raw && nested.some((l) => /^\s*-\s/.test(l))) {
      meta[key] = nested.filter((l) => /^\s*-\s/.test(l)).map((l) => unquote(l.replace(/^\s*-\s+/, '').trim()))
    } else if (raw === 'true' || raw === 'false') {
      meta[key] = raw === 'true'
    } else if (raw.startsWith('[') && raw.endsWith(']')) {
      meta[key] = raw.slice(1, -1).split(',').map((v) => unquote(v.trim())).filter(Boolean)
    } else {
      // A plain scalar may wrap onto indented lines.
      meta[key] = unquote([raw, ...nested.map((l) => l.trim())].join(' ').trim())
    }
  }
  return { meta, body: text.slice(m[0].length) }
}

/** Every path a scan has listed, with its source: the only SKILL.md files the page may read or remove. */
const known = new Map<string, Skill['source']>()

async function readSkill(path: string, source: Skill['source'], plugin?: string, linked?: boolean): Promise<Skill | undefined> {
  try {
    const { meta } = parseFrontmatter(await readFile(path, 'utf8'))
    const dirName = path.split('/').at(-2) ?? ''
    const base = typeof meta.name === 'string' && meta.name ? meta.name : dirName
    const tools = meta['allowed-tools']
    known.set(path, source)
    return {
      name: plugin ? `${plugin}:${base}` : base,
      description: typeof meta.description === 'string' ? meta.description : '',
      source,
      plugin,
      path,
      argumentHint: typeof meta['argument-hint'] === 'string' ? meta['argument-hint'] : undefined,
      allowedTools: Array.isArray(tools) ? tools : typeof tools === 'string' ? tools.split(/[\s,]+/).filter(Boolean) : undefined,
      userInvocable: typeof meta['user-invocable'] === 'boolean' ? meta['user-invocable'] : undefined,
      linked: linked || undefined,
    }
  } catch {
    return undefined
  }
}

async function skillsIn(dir: string, source: Skill['source'], plugin?: string) {
  let entries: string[]
  try {
    entries = await readdir(dir)
  } catch {
    return []
  }
  const found = await Promise.all(
    entries
      .filter((e) => !e.startsWith('.'))
      .map(async (e) => {
        const file = join(dir, e, 'SKILL.md')
        if (!existsSync(file)) return undefined
        const linked = (await lstat(join(dir, e))).isSymbolicLink()
        return readSkill(file, source, plugin, linked)
      }),
  )
  return found.filter((s): s is Skill => !!s)
}

async function readJson(path: string): Promise<Record<string, unknown>> {
  try {
    return JSON.parse(await readFile(path, 'utf8'))
  } catch {
    return {}
  }
}

type Installed = { plugins?: Record<string, { scope?: string; projectPath?: string; installPath?: string }[]> }

/** Plugins enabled for `cwd`: user settings, then the project's own settings win. */
async function enabledPlugins(home: string, cwd?: string) {
  const layers = [join(home, '.claude', 'settings.json')]
  if (cwd) layers.push(join(cwd, '.claude', 'settings.json'), join(cwd, '.claude', 'settings.local.json'))
  const enabled: Record<string, boolean> = {}
  for (const file of layers) {
    const e = (await readJson(file)).enabledPlugins
    if (e && typeof e === 'object') Object.assign(enabled, e)
  }
  const installed = (await readJson(join(home, '.claude', 'plugins', 'installed_plugins.json'))) as Installed
  return Object.entries(enabled)
    .filter(([, on]) => on === true)
    .flatMap(([key]) => {
      const entry = installed.plugins?.[key]?.find((p) => p.scope !== 'project' || p.projectPath === cwd)
      return entry?.installPath ? [{ name: key.split('@')[0], path: entry.installPath }] : []
    })
}

/** Skills a session in `cwd` would have (plus Codex's), for the list; `home` is for tests. */
export async function scanSkills({ cwd, home = HOME }: { cwd?: string; home?: string } = {}) {
  const plugins = await enabledPlugins(home, cwd)
  const groups = await Promise.all([
    cwd && cwd !== home ? skillsIn(join(cwd, '.claude', 'skills'), 'project') : [],
    skillsIn(join(home, '.claude', 'skills'), 'user'),
    ...plugins.map(async (p) => {
      const root = join(p.path, 'SKILL.md')
      const own = existsSync(root) ? await readSkill(root, 'plugin', p.name) : undefined
      return [...(own ? [own] : []), ...(await skillsIn(join(p.path, 'skills'), 'plugin', p.name))]
    }),
    skillsIn(join(home, '.codex', 'skills'), 'codex'),
  ])
  return groups.flat()
}

/** A listed SKILL.md's text; undefined for any path a scan did not list. */
export async function skillFile(path: string) {
  if (!known.has(path)) return undefined
  try {
    return await readFile(path, 'utf8')
  } catch {
    return undefined
  }
}

export function revealSkill(path: string) {
  if (!known.has(path)) return false
  Bun.spawn(['open', '-R', path], { stdout: 'ignore', stderr: 'ignore' })
  return true
}

/** A free name in the Trash, the way Finder numbers duplicates. */
function trashPath(trash: string, name: string) {
  let p = join(trash, name)
  for (let i = 2; existsSync(p); i++) p = join(trash, `${name} ${i}`)
  return p
}

/**
 * Removes a listed user, project or Codex skill. A linked skill loses only its
 * link, so the folder it points to (and every agent sharing it) keeps it; a
 * real folder moves to the Trash, never deleted outright. Plugin skills leave
 * with their plugin.
 */
export async function removeSkill(path: string, { home = HOME } = {}) {
  const source = known.get(path)
  if (!source) throw new Error('Not a listed skill.')
  if (source === 'plugin') throw new Error('Plugin skills leave with their plugin; uninstall the plugin instead.')
  const dir = dirname(path)
  // Only ever a direct child of a skills folder.
  if (basename(dirname(dir)) !== 'skills') throw new Error('Not a skill folder.')
  if ((await lstat(dir)).isSymbolicLink()) await unlink(dir)
  else {
    const trash = join(home, '.Trash')
    await mkdir(trash, { recursive: true })
    try {
      await rename(dir, trashPath(trash, basename(dir)))
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'EXDEV') throw new Error('This skill is on another disk; move it to the Trash in Finder.')
      throw err
    }
  }
  known.delete(path)
}

/**
 * Uninstalls a plugin with all it brings (skills, servers, commands), from the
 * scope it was installed in for this folder. Every probe closes so the next
 * list reads the change.
 */
export async function uninstallPlugin(name: string, cwd: string, { home = HOME } = {}) {
  const installed = (await readJson(join(home, '.claude', 'plugins', 'installed_plugins.json'))) as Installed
  const hit = Object.entries(installed.plugins ?? {}).find(([key]) => key.split('@')[0] === name)
  if (!hit) throw new Error('No installed plugin by that name.')
  const [key, entries] = hit
  const entry = entries.find((p) => p.scope !== 'project' || p.projectPath === cwd) ?? entries[0]
  const at = entry?.projectPath && existsSync(entry.projectPath) ? entry.projectPath : cwd
  await run([claudeBin(), 'plugin', 'uninstall', key, '-s', entry?.scope ?? 'user'], at)
  closeAllProbes()
}
