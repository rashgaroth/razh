import type { Database } from 'bun:sqlite'
import { strings } from '../workspace/db'

/**
 * Agent definitions: a role, a standing prompt, the built-in tools it may use
 * and the workspace folders it may change. Agents belong to one workspace.
 */

/** How an agent session started: its direct chat with Dwi, or a task run. */
export type SessionKind = 'chat' | 'task'

/** Built-in Claude Code tools an agent can be given. */
export const AGENT_TOOLS = ['Read', 'Grep', 'Glob', 'Edit', 'Write', 'Bash', 'WebSearch', 'WebFetch'] as const
export type AgentTool = (typeof AGENT_TOOLS)[number]

/** Tokens a day an agent gets unless told otherwise. */
export const DEFAULT_DAILY_TOKENS = 2_000_000

export type Agent = {
  id: string
  workspaceId: string
  name: string
  role: string
  prompt: string
  tools: AgentTool[]
  /** Workspace folders it may change; it may read all of them. */
  folders: string[]
  /** A model alias or id; none means the CLI default. */
  model?: string
  /** Input, output and cache-write tokens it may use per local day; cache reads are not counted. */
  dailyTokens: number
  enabled: boolean
  /** The session where Dwi talks to this agent directly, once there is one. */
  chatSessionId?: string
  /** Its picture: an emoji, `image:<ext>:<version>` for an uploaded one (see `avatar.ts`), or empty for its initial. */
  avatar: string
  createdAt: number
}

export type AgentInput = Omit<Agent, 'id' | 'workspaceId' | 'createdAt' | 'chatSessionId' | 'avatar'>

/** Starting points for new agents; the user edits them like any other. */
export const PRESETS: Record<'marketing' | 'reviewer' | 'fullstack', Omit<AgentInput, 'folders' | 'enabled' | 'dailyTokens'>> = {
  marketing: {
    name: 'Marketing',
    role: 'Writes marketing copy, announcements and content plans',
    prompt:
      'You write marketing material for the products in this workspace: launch notes, social posts, landing page copy and content plans. Read the code and docs only to get facts right. Keep copy short, concrete and free of hype. Put drafts in Markdown files under a `marketing/` folder of the project you were given, on a branch, and open a pull request.',
    tools: ['Read', 'Grep', 'Glob', 'Write', 'Edit', 'Bash', 'WebSearch', 'WebFetch'],
    model: 'sonnet',
  },
  reviewer: {
    name: 'Code reviewer',
    role: 'Reviews pull requests and recent changes for bugs',
    prompt:
      'You review code. Read the change (a pull request with `gh pr diff`, or the commits named in the task), look for correctness bugs, security issues and broken conventions from the project guide, and report findings grouped by severity: Critical, High, Medium, Low. Post the review with `gh pr review --comment` when the task names a pull request. Do not change files.',
    tools: ['Read', 'Grep', 'Glob', 'Bash'],
    model: 'sonnet',
  },
  fullstack: {
    name: 'Fullstack',
    role: 'Fixes bugs and builds small features across the stack',
    prompt:
      'You are a fullstack engineer. Fix the bug or build the feature the task describes, following each project guide (CLAUDE.md or AGENTS.md). Keep the change small and focused, add or update tests where the project keeps them, run its typecheck, tests and lint, then commit on a branch and open a pull request.',
    tools: ['Read', 'Grep', 'Glob', 'Edit', 'Write', 'Bash', 'WebFetch'],
  },
}

type Row = {
  id: string
  workspace_id: string
  name: string
  role: string
  prompt: string
  tools: string
  folders: string
  model: string | null
  daily_tokens: number
  enabled: number
  chat_session_id: string | null
  avatar: string
  created_at: number
}

const toAgent = (r: Row): Agent => ({
  id: r.id,
  workspaceId: r.workspace_id,
  name: r.name,
  role: r.role,
  prompt: r.prompt,
  tools: strings(r.tools).filter((t): t is AgentTool => AGENT_TOOLS.includes(t as AgentTool)),
  folders: strings(r.folders),
  model: r.model ?? undefined,
  dailyTokens: r.daily_tokens,
  enabled: !!r.enabled,
  chatSessionId: r.chat_session_id ?? undefined,
  avatar: r.avatar ?? '',
  createdAt: r.created_at,
})

/** Agents in the database; `onChange` hears the workspace of every write. */
export function createAgentStore(db: Database, onChange: (workspaceId: string) => void = () => {}) {
  const one = db.query<Row, [string]>('SELECT * FROM agents WHERE id = ?')
  const get = (id: string) => {
    const r = one.get(id)
    return r ? toAgent(r) : undefined
  }
  const write = (id: string, a: AgentInput) =>
    db
      .query('UPDATE agents SET name = ?, role = ?, prompt = ?, tools = ?, folders = ?, model = ?, daily_tokens = ?, enabled = ? WHERE id = ?')
      .run(a.name, a.role, a.prompt, JSON.stringify(a.tools), JSON.stringify(a.folders), a.model ?? null, a.dailyTokens, a.enabled ? 1 : 0, id)

  return {
    get,
    list: (workspaceId: string) => db.query<Row, [string]>('SELECT * FROM agents WHERE workspace_id = ? ORDER BY created_at').all(workspaceId).map(toAgent),
    create(workspaceId: string, input: AgentInput) {
      const id = crypto.randomUUID()
      db.query('INSERT INTO agents (id, workspace_id, name, role, prompt, tools, folders, daily_tokens, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').run(
        id,
        workspaceId,
        input.name,
        input.role,
        input.prompt,
        '[]',
        '[]',
        input.dailyTokens,
        Date.now(),
      )
      write(id, input)
      onChange(workspaceId)
      return get(id)!
    },
    update(id: string, patch: Partial<AgentInput>) {
      const a = get(id)
      if (!a) throw new Error('No agent with this id.')
      write(id, { ...a, ...patch })
      onChange(a.workspaceId)
      return get(id)!
    },
    remove(id: string) {
      const a = get(id)
      if (!a) return false
      db.query('DELETE FROM agents WHERE id = ?').run(id)
      onChange(a.workspaceId)
      return true
    },
    /** Sets the agent's picture (see `Agent.avatar`). */
    setAvatar(id: string, avatar: string) {
      const a = get(id)
      if (!a) throw new Error('No agent with this id.')
      db.query('UPDATE agents SET avatar = ? WHERE id = ?').run(avatar, id)
      onChange(a.workspaceId)
      return get(id)!
    },
    /** Remembers the session of the agent's direct chat. */
    setChat(id: string, sessionId: string) {
      const a = get(id)
      if (!a) throw new Error('No agent with this id.')
      db.query('UPDATE agents SET chat_session_id = ? WHERE id = ?').run(sessionId, id)
      onChange(a.workspaceId)
    },
    /** Records that a session belongs to an agent, as its direct chat or as a task run. */
    own(sessionId: string, agentId: string, kind: SessionKind) {
      db.query('INSERT OR REPLACE INTO agent_sessions (session_id, agent_id, kind) VALUES (?, ?, ?)').run(sessionId, agentId, kind)
    },
    /** Who a session belongs to; the agent may since have been removed. */
    owner: (sessionId: string) =>
      db.query<{ agentId: string; kind: SessionKind }, [string]>('SELECT agent_id AS agentId, kind FROM agent_sessions WHERE session_id = ?').get(sessionId) ??
      undefined,
    /** Every session of one agent, of the agents of one workspace, or of every agent when neither is named. */
    sessions: ({ workspaceId, agentId }: { workspaceId?: string; agentId?: string } = {}) =>
      db
        .query<{ id: string }, [string | null, string | null]>(
          `SELECT s.session_id AS id FROM agent_sessions s LEFT JOIN agents a ON a.id = s.agent_id
           WHERE (?1 IS NULL OR a.workspace_id = ?1) AND (?2 IS NULL OR s.agent_id = ?2)`,
        )
        .all(workspaceId ?? null, agentId ?? null)
        .map((r) => r.id),
    /** The agent whose direct chat is this session. */
    byChat: (sessionId: string) => {
      const r = db.query<Row, [string]>('SELECT * FROM agents WHERE chat_session_id = ?').get(sessionId)
      return r ? toAgent(r) : undefined
    },
    /** Books tokens an agent spent on one turn, of a task run or of its direct chat. */
    spend(id: string, tokens: number, at = Date.now()) {
      if (tokens > 0 && get(id)) db.query('INSERT INTO agent_usage (agent_id, at, tokens) VALUES (?, ?, ?)').run(id, at, Math.round(tokens))
    },
    /** Tokens an agent spent since `since` (ms). */
    spentSince: (id: string, since: number) =>
      db.query<{ n: number | null }, [string, number]>('SELECT SUM(tokens) AS n FROM agent_usage WHERE agent_id = ? AND at >= ?').get(id, since)?.n ?? 0,
    /** Keeps each agent's folders inside the workspace's after the workspace drops one. */
    trimFolders(workspaceId: string, folders: string[]) {
      for (const a of db.query<Row, [string]>('SELECT * FROM agents WHERE workspace_id = ?').all(workspaceId).map(toAgent)) {
        const kept = a.folders.filter((f) => folders.includes(f))
        if (kept.length !== a.folders.length) write(a.id, { ...a, folders: kept })
      }
    },
  }
}

/** The store as the queue and the routes use it. */
export type AgentStore = ReturnType<typeof createAgentStore>
