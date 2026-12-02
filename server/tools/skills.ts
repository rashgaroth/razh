import { existsSync } from 'node:fs'
import { lstat, readdir, readFile, unlink } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { claudeBin } from '../claude/cli'
import { runCommand } from '../core/command'
import { readJson } from '../core/json'
import { moveToTrash } from '../core/trash'
import { closeAllProbes } from './mcp'

/**
 * Skills and plugins for the MCP & Skills page, read from disk: the user's,
 * the project's, enabled plugins' and Codex's. Only SKILL.md files a scan has
 * listed may be read or removed.
 */

const HOME = homedir()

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
  else await moveToTrash(dir, { home })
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
  await runCommand([claudeBin(), 'plugin', 'uninstall', key, '-s', entry?.scope ?? 'user'], at)
  closeAllProbes()
}
