/** The parts of `/api/mcp` the Skills & MCP tab reads (the full shape lives in `server/tools/mcp.ts`). */
export type Server = { name: string; status: ServerState; error?: string; tools: unknown[] }
export type ServerState = 'connected' | 'failed' | 'needs-auth' | 'pending' | 'disabled' | 'configured'
export type McpList = { claude: Server[]; codex: Server[]; errors: { claude?: string; codex?: string }; signingIn?: string[] }

/** Each state's words and dot, matching the MCP & Skills page. */
export const STATUS: Record<ServerState, { label: string; dot: string }> = {
  connected: { label: 'Connected', dot: 'bg-running' },
  pending: { label: 'Connecting…', dot: 'bg-waiting animate-pulse motion-reduce:animate-none' },
  'needs-auth': { label: 'Needs sign-in', dot: 'ring-[1.5px] ring-inset ring-waiting' },
  failed: { label: 'Failed', dot: 'bg-error' },
  disabled: { label: 'Disabled', dot: 'ring-[1.5px] ring-inset ring-hairline' },
  configured: { label: 'Configured', dot: 'bg-ink-3/60' },
}

/** Groups in the order they ask for the user: sign-ins and failures before the servers that just work. */
const GROUPS: { label: string; states: ServerState[] }[] = [
  { label: 'Needs sign-in', states: ['needs-auth'] },
  { label: 'Failed', states: ['failed'] },
  { label: 'Connecting', states: ['pending'] },
  { label: 'Connected', states: ['connected', 'configured'] },
  { label: 'Disabled', states: ['disabled'] },
]

/** A server's own name, with where it comes from (a claude.ai connector, a plugin) set apart. */
export function nameOf(s: Server): { name: string; from?: string } {
  if (s.name.startsWith('claude.ai ')) return { name: s.name.slice('claude.ai '.length), from: 'claude.ai' }
  const plugin = /^plugin:([^:]+):(.+)$/.exec(s.name)
  if (plugin) return { name: plugin[2], from: plugin[1] === plugin[2] ? 'plugin' : `plugin ${plugin[1]}` }
  return { name: s.name }
}

/** Every word of the filter appears in the text, case aside. */
export function matches(filter: string, ...text: (string | undefined)[]) {
  const hay = text.join(' ').toLowerCase()
  return filter.toLowerCase().split(/\s+/).every((w) => hay.includes(w))
}

/** Servers matching the filter, grouped by what they need, each group alphabetical. Empty groups drop out. */
export function serverGroups(servers: Server[], filter = '') {
  const shown = servers.filter((s) => matches(filter, s.name))
  return GROUPS.map((g) => ({
    label: g.label,
    items: shown.filter((s) => g.states.includes(s.status)).sort((a, b) => nameOf(a).name.localeCompare(nameOf(b).name)),
  })).filter((g) => g.items.length > 0)
}
