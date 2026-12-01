/** Shapes of /api/mcp and /api/skills (mirrors server/tools.ts) and how the page groups and labels them. */

export type McpState = 'connected' | 'failed' | 'needs-auth' | 'pending' | 'disabled' | 'configured'
export type McpTool = { name: string; description?: string; readOnly?: boolean; destructive?: boolean }
export type McpServer = {
  provider: 'claude' | 'codex'
  name: string
  status: McpState
  scope: string
  plugin?: string
  error?: string
  version?: string
  tools: McpTool[]
  config: { type?: string; command?: string; args?: string[]; url?: string; envKeys: string[]; headerKeys: string[] }
  /** Every place Claude's config holds this server (removable servers only). */
  places?: { scope: 'user' | 'local' | 'project'; cwd: string }[]
}
export type McpList = { cwd: string; claude: McpServer[]; codex: McpServer[]; errors: { claude?: string; codex?: string } }

export type Skill = {
  name: string
  description: string
  source: 'project' | 'user' | 'plugin' | 'codex'
  plugin?: string
  path: string
  argumentHint?: string
  allowedTools?: string[]
  userInvocable?: boolean
  /** The folder is a symlink, often into ~/.agents/skills shared with other agents. */
  linked?: boolean
}

/** What the page is showing: every project (the home folder), one project, or one live session's run. */
export type Context = { cwd?: string; sessionId?: string }

export const REMOVABLE = ['user', 'project', 'local']

/** The name a row shows: plugin and claude.ai prefixes move to the second line. */
export function shortName(s: McpServer) {
  if (s.plugin) return s.name.split(':').slice(2).join(':') || s.name
  if (s.scope === 'claudeai') return s.name.replace(/^claude\.ai\s+/, '')
  return s.name
}

/** Where a server points, for the row's second line. */
export function target(s: McpServer) {
  const { url, command, args, type } = s.config
  if (url) {
    try {
      return new URL(url).host
    } catch {
      return url
    }
  }
  if (command) return [command.split('/').pop(), ...(args ?? [])].join(' ')
  return type ?? ''
}

export const STATUS: Record<McpState, { label: string; dot: string; pulse?: boolean }> = {
  connected: { label: 'Connected', dot: 'bg-running' },
  pending: { label: 'Connecting…', dot: 'bg-waiting', pulse: true },
  'needs-auth': { label: 'Needs sign-in', dot: 'ring-[1.5px] ring-inset ring-waiting' },
  failed: { label: 'Failed', dot: 'bg-error' },
  disabled: { label: 'Disabled', dot: 'ring-[1.5px] ring-inset ring-hairline' },
  configured: { label: 'Configured', dot: 'bg-ink-3/60' },
}

/** Healthy servers first within a group, then alphabetical. */
const RANK: Record<McpState, number> = { connected: 0, configured: 1, pending: 2, 'needs-auth': 3, failed: 4, disabled: 5 }

export type Group<T> = { key: string; label: string; items: T[] }

export function mcpGroups(list: McpList, project: boolean): Group<McpServer>[] {
  const order: [string, string, (s: McpServer) => boolean][] = [
    ['here', project ? 'This project' : 'Home folder', (s) => s.scope === 'local' || s.scope === 'project'],
    ['user', 'User', (s) => s.scope === 'user'],
    ['claudeai', 'claude.ai', (s) => s.scope === 'claudeai'],
    ['plugin', 'Plugins', (s) => s.scope === 'plugin'],
    ['other', 'Managed', () => true],
  ]
  const groups: Group<McpServer>[] = order.map(([key, label]) => ({ key, label, items: [] }))
  for (const s of list.claude) groups[order.findIndex(([, , match]) => match(s))].items.push(s)
  groups.push({ key: 'codex', label: 'Codex', items: [...list.codex] })
  for (const g of groups) g.items.sort((a, b) => RANK[a.status] - RANK[b.status] || shortName(a).localeCompare(shortName(b)))
  return groups.filter((g) => g.items.length > 0)
}

export function skillGroups(skills: Skill[]): Group<Skill>[] {
  const map = new Map<string, Group<Skill>>()
  const add = (key: string, label: string, s: Skill) => {
    if (!map.has(key)) map.set(key, { key, label, items: [] })
    map.get(key)!.items.push(s)
  }
  for (const s of skills) {
    if (s.source === 'plugin') add(`plugin:${s.plugin}`, `Plugin · ${s.plugin}`, s)
    else add(s.source, { project: 'This project', user: 'User', codex: 'Codex' }[s.source], s)
  }
  const rank = (k: string) => (k === 'project' ? 0 : k === 'user' ? 1 : k === 'codex' ? 3 : 2)
  return [...map.values()]
    .sort((a, b) => rank(a.key) - rank(b.key) || a.label.localeCompare(b.label))
    .map((g) => ({ ...g, items: g.items.sort((a, b) => a.name.localeCompare(b.name)) }))
}

export const mcpKey = (s: McpServer) => `mcp:${s.provider}:${s.name}`
export const skillKey = (s: Skill) => `skill:${s.path}`

export function matches(q: string, ...fields: (string | undefined)[]) {
  if (!q) return true
  const hay = fields.join(' ').toLowerCase()
  return q.toLowerCase().split(/\s+/).every((w) => hay.includes(w))
}
