import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { McpServerStatus, Query } from '@anthropic-ai/claude-agent-sdk'
import { claudeBin, idle } from '../claude/cli'
import { query } from '../claude/query'
import { runCommand } from '../core/command'
import { readJson } from '../core/json'

/**
 * MCP servers for the MCP & Skills page. Claude's come from a probe session in
 * the picked folder (or the live run of a session), which is the only source
 * that knows status, tools, plugins and claude.ai connectors. Codex's come
 * from `codex mcp list --json`. Env and header values never leave this module.
 */

const HOME = homedir()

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

/** Ends every folder's probe, so the next visit sees servers a plugin change added or removed. */
export function closeAllProbes() {
  for (const cwd of [...probes.keys()]) closeProbe(cwd)
}

/** Scopes the CLI can remove from; plugin servers and claude.ai connectors are managed where they come from. */
export const REMOVABLE = ['user', 'project', 'local'] as const

export async function removeMcp(provider: 'claude' | 'codex', name: string, scope: string, cwd: string) {
  if (provider === 'codex') {
    const bin = Bun.which('codex')
    if (!bin) throw new Error('Codex is not installed.')
    await runCommand([bin, 'mcp', 'remove', name], cwd)
    return
  }
  if (!(REMOVABLE as readonly string[]).includes(scope)) throw new Error('This server is not removable here.')
  await runCommand([claudeBin(), 'mcp', 'remove', name, '-s', scope], cwd)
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
      await runCommand([claudeBin(), 'mcp', 'remove', name, '-s', p.scope], p.cwd)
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
  const list = JSON.parse(await runCommand([bin, 'mcp', 'list', '--json'], HOME)) as CodexEntry[]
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
