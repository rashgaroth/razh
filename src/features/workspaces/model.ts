import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect } from 'react'
import { api } from '@/lib/api'
import { listenApp } from '@/lib/ws'

/** Workspaces as the server keeps them, with their agents, notes, tasks and inbox, plus the calls that change them. */

export type GuideState = 'none' | 'generating' | 'ready' | 'error'

/** The permission modes an agent session starts in: Ask, Auto-edit or Bypass. */
export type AgentMode = 'default' | 'acceptEdits' | 'bypassPermissions'

export type Workspace = {
  id: string
  name: string
  /** One line on what it is for; empty until written or taken from its CLAUDE.md. */
  description: string
  /** Key into the page's icon set. */
  icon: string
  folders: string[]
  groups: string[]
  autoRun: boolean
  /** The mode every new chat or task run of its agents starts in. */
  permissionMode: AgentMode
  guideState: GuideState
  guideError?: string
  createdAt: number
}

export const AGENT_TOOLS = ['Read', 'Grep', 'Glob', 'Edit', 'Write', 'Bash', 'WebSearch', 'WebFetch'] as const
export type AgentTool = (typeof AGENT_TOOLS)[number]

export type Agent = {
  id: string
  workspaceId: string
  name: string
  role: string
  prompt: string
  tools: AgentTool[]
  folders: string[]
  model?: string
  dailyTokens: number
  enabled: boolean
  /** The session of its direct chat with Dwi, once one was started. */
  chatSessionId?: string
  /** Its picture: an emoji, `image:<ext>:<version>` for an uploaded one, or empty for its initial. */
  avatar: string
  createdAt: number
  /** Tokens its tasks used today. */
  usedToday: number
}

export type ItemStatus = 'open' | 'queued' | 'running' | 'waiting' | 'review' | 'done' | 'failed' | 'cancelled'

/** The assignee that means Dwi; any other string is an agent id. */
export const DWI = 'dwi'

export type Item = {
  id: string
  workspaceId: string
  kind: 'note' | 'task'
  title: string
  body: string
  assignee: string | null
  status: ItemStatus
  origin: 'manual' | 'inbox' | 'followup'
  reports: number
  sources: string[]
  sessionId?: string
  /** The agent chat that handed this task out. */
  requestedBy?: string
  costUsd?: number
  tokens?: number
  error?: string
  createdAt: number
  updatedAt: number
  finishedAt?: number
}

export type InboxMessage = {
  id: string
  source: string
  chatId: string
  chatName?: string
  sender: string
  text: string
  images: string[]
  receivedAt: number
  state: 'pending' | 'processing' | 'done' | 'error'
  outcome?: 'task' | 'duplicate' | 'note' | 'followup' | 'ignored'
  itemId?: string
}

/** A workspace as the grid lists it, with what needs Dwi and what runs right now. */
export type WorkspaceCard = Workspace & { agents: number; needsYou: number; running: number; toSort: number }

export type WorkspaceDetail = Workspace & { dir: string; guide: string; agents: Agent[]; items: Item[]; inbox: InboxMessage[] }

export type QueueState = { concurrency: number; paused: boolean; running: number; waiting: number; queued: number }

export type WhatsAppStatus = { state: 'off' | 'connecting' | 'qr' | 'open'; qr?: string; me?: string; error?: string }
export type Group = { id: string; name: string; size: number }

export const MAX_FOLDERS = 3
export const MAX_CONCURRENCY = 4

/** JSON request options for `api()`. */
export const send = (method: string, body?: unknown) => ({
  method,
  headers: { 'content-type': 'application/json' },
  body: body === undefined ? undefined : JSON.stringify(body),
})

/** Refetches workspace data whenever the server says something changed. One listener per page. */
export function useWorkspaceEvents() {
  const queryClient = useQueryClient()
  useEffect(
    () =>
      listenApp((e) => {
        if (e.type === 'workspace') {
          void queryClient.invalidateQueries({ queryKey: ['workspaces'] })
          void queryClient.invalidateQueries({ queryKey: ['workspace', e.workspaceId] })
          // Task status moves the queue's counts, and a new agent chat or task run is a new session.
          void queryClient.invalidateQueries({ queryKey: ['queue'] })
          void queryClient.invalidateQueries({ queryKey: ['sessions'] })
        }
        if (e.type === 'queue') void queryClient.invalidateQueries({ queryKey: ['queue'] })
        if (e.type === 'whatsapp') void queryClient.invalidateQueries({ queryKey: ['whatsapp'] })
      }),
    [queryClient],
  )
}

export const useWorkspaces = () => useQuery({ queryKey: ['workspaces'], queryFn: () => api<WorkspaceCard[]>('/api/workspaces') })

export const useWorkspace = (id?: string) =>
  useQuery({ queryKey: ['workspace', id], queryFn: () => api<WorkspaceDetail>(`/api/workspaces/${id}`), enabled: !!id })

export const useQueue = () => useQuery({ queryKey: ['queue'], queryFn: () => api<QueueState>('/api/queue') })

export const useWhatsApp = () => useQuery({ queryKey: ['whatsapp'], queryFn: () => api<WhatsAppStatus>('/api/whatsapp') })

/**
 * One call that changes workspace data. The page refetches from the server's
 * change event, so callers only handle errors and what to show next.
 */
export function useCall<T = unknown, V = void>(call: (vars: V) => Promise<T>) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: call,
    // The socket event refetches too; this covers a socket that is reconnecting.
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['workspace'] }),
  })
}

/** Who has an item, in words. */
export function assigneeName(assignee: string | null, agents: Agent[]) {
  if (!assignee) return 'Nobody'
  if (assignee === DWI) return 'Dwi'
  return agents.find((a) => a.id === assignee)?.name ?? 'Removed agent'
}

/** How a task's status reads, always in words; `tone` picks the glyph color. */
export const STATUS: Record<ItemStatus, { label: string; tone: 'running' | 'waiting' | 'error' | 'quiet' | 'done' | 'review' }> = {
  open: { label: 'Open', tone: 'quiet' },
  queued: { label: 'Queued', tone: 'quiet' },
  running: { label: 'Running', tone: 'running' },
  waiting: { label: 'Needs approval', tone: 'waiting' },
  review: { label: 'To review', tone: 'review' },
  done: { label: 'Done', tone: 'done' },
  failed: { label: 'Failed', tone: 'error' },
  cancelled: { label: 'Stopped', tone: 'quiet' },
}

/** Task groups, in the order the list shows them: what needs Dwi first, finished work last. */
export const GROUPS: { key: string; label: string; has: (t: Item) => boolean }[] = [
  { key: 'you', label: 'Needs you', has: (t) => t.status === 'waiting' || t.status === 'review' || (t.assignee === DWI && t.status === 'open') },
  { key: 'agents', label: 'With agents', has: (t) => t.status === 'running' || t.status === 'queued' },
  { key: 'open', label: 'Open', has: (t) => t.status === 'open' && t.assignee !== DWI },
  { key: 'stopped', label: 'Failed or stopped', has: (t) => t.status === 'failed' || t.status === 'cancelled' },
  { key: 'done', label: 'Done', has: (t) => t.status === 'done' },
]
