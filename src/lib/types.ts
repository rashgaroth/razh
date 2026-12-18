export type Provider = 'claude' | 'codex'

export const PROVIDER_LABEL: Record<Provider, string> = { claude: 'Claude Code', codex: 'Codex' }

export type SessionRow = {
  sessionId: string
  provider: Provider
  /** Model the session last used (Codex only). */
  model?: string
  summary: string
  lastModified: number
  createdAt?: number
  fileSize?: number
  customTitle?: string
  firstPrompt?: string
  gitBranch?: string
  cwd?: string
  tag?: string
  /** Status of a run this app is driving, if any. */
  runStatus?: import("./ws").RunStatus
  /** A run here is waiting on the user to answer a question (not a tool approval). */
  asking?: boolean
  /** A run here is in plan mode. */
  plan?: boolean
  /** PID of a Claude Code process outside this app holding the session. */
  livePid?: number
  archived?: boolean
  /** RAZH has driven this session at least once (started or resumed here). */
  razh?: boolean
  /** A schedule's run: it lives on the Schedules page, not in the session list. */
  scheduled?: boolean
}

export type Block =
  | { type: 'text'; text: string }
  | { type: 'thinking'; thinking: string }
  | { type: 'tool_use'; id: string; name: string; input: Record<string, unknown> }
  /** `images`: ids of the images the tool returned (a screenshot it read, one an agent shared). */
  | { type: 'tool_result'; tool_use_id: string; is_error: boolean; content: string; images?: string[] }
  /** `url` is a local object URL on a message that has not round-tripped yet. */
  | { type: 'image'; id?: string; url?: string }
  /** A PDF (name only) or a long paste, which keeps its `text`. */
  | { type: 'document'; title?: string; mediaType?: string; text?: string }

export type HistoryMessage = {
  uuid: string
  type: 'user' | 'assistant' | 'system'
  model?: string
  content: Block[]
  /** On a message shown before it reached the transcript: how many transcript messages existed when it was sent. */
  sentAfter?: number
}
