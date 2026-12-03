import type { SuggestionRow } from './Suggestions'

/**
 * Agents a Claude message can address with `@Name`. The mention is sent as
 * typed; the server gives every Claude run the tools behind it (the scheduler
 * MCP server), whose instructions tell Claude what the mention means.
 */
const AGENTS = [{ name: 'Scheduler', detail: 'Create, change or run schedules' }]

/** Agent rows for an `@` query, ahead of the files. */
export function agentRows(query: string): SuggestionRow[] {
  const q = query.toLowerCase()
  return AGENTS.filter((a) => a.name.toLowerCase().startsWith(q)).map((a) => ({ key: `agent:${a.name}`, label: a.name, detail: a.detail, group: 'Agents' }))
}
