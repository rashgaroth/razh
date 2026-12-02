import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { create } from 'zustand'
import { createJSONStorage, persist } from 'zustand/middleware'
import { api } from '@/lib/api'
import type { Provider } from '@/lib/types'

/** Shapes returned by `server/git.ts`. */

export type Repo = { path: string; name: string }
export type FileCode = 'M' | 'A' | 'D' | 'R' | 'U'
export type GitFile = { path: string; oldPath?: string; code: FileCode; staged: boolean; unstaged: boolean; untracked: boolean }
export type GitStatus = {
  oid: string
  branch: string
  detached: boolean
  initial: boolean
  upstream?: string
  ahead: number
  behind: number
  files: GitFile[]
  truncated: boolean
  remotes: string[]
  lastFetched?: number
}
export type Branch = { name: string; remote: boolean; upstream?: string; head: boolean; time: number }
export type Commit = {
  sha: string
  parents: string[]
  author: string
  time: number
  subject: string
  refs: { name: string; kind: 'local' | 'remote' | 'tag'; head?: boolean }[]
  unpushed: boolean
}
export type Diff = { patch: string; truncated: boolean; message?: string }

export type GitActionBody =
  | { action: 'fetch' | 'pull' | 'push' }
  | { action: 'commit'; summary: string; description?: string; paths: string[] }
  | { action: 'switch'; branch: string; remote?: boolean }
  | { action: 'branch'; name: string }

const q = (params: Record<string, string | undefined>) =>
  new URLSearchParams(Object.entries(params).filter((e): e is [string, string] => e[1] !== undefined)).toString()

/** Git's own message from a failed call. */
export function gitError(err: Error | null) {
  if (!err) return undefined
  const raw = err.message.replace(/^\d{3}\s+/, '')
  try {
    return (JSON.parse(raw) as { error?: string }).error ?? raw
  } catch {
    return raw
  }
}

export const useRepos = (cwd?: string) =>
  useQuery({
    queryKey: ['git', 'repos', cwd],
    queryFn: () => api<{ inside: boolean; repos: Repo[] }>(`/api/git/repos?${q({ cwd })}`),
    enabled: !!cwd,
    staleTime: 30_000,
  })

/** No file watchers: status polls while someone looks (the Git tab fast, the tab badge slower; the fastest wins). */
export const useStatus = (repo: string | undefined, every: number | false) =>
  useQuery({
    queryKey: ['git', repo, 'status'],
    queryFn: () => api<GitStatus>(`/api/git/status?${q({ repo })}`),
    enabled: !!repo,
    refetchInterval: every,
  })

/** The repo picked for a folder of repos, remembered per session folder. */
const usePicked = create<{ picks: Record<string, string>; pick: (cwd: string, repo: string) => void }>()(
  persist(
    (set) => ({ picks: {}, pick: (cwd, repo) => set((s) => ({ picks: { ...s.picks, [cwd]: repo } })) }),
    { name: 'razh:git-repos', version: 1, storage: createJSONStorage(() => localStorage) },
  ),
)

/** The repo the Git tab shows for a session folder: the one picked there, else the first found. */
export function useRepo(cwd?: string) {
  const repos = useRepos(cwd)
  const picked = usePicked((s) => (cwd ? s.picks[cwd] : undefined))
  const list = repos.data?.repos ?? []
  const repo = list.find((r) => r.path === picked) ?? list[0]
  return { repos, list, repo, pick: (r: Repo) => cwd && usePicked.getState().pick(cwd, r.path) }
}

export const useBranches = (repo: string, enabled: boolean) =>
  useQuery({ queryKey: ['git', repo, 'branches'], queryFn: () => api<Branch[]>(`/api/git/branches?${q({ repo })}`), enabled })

/** Refetched whenever HEAD moves or the branch's counts change. */
export const useLog = (repo: string, status?: GitStatus) =>
  useQuery({
    queryKey: ['git', repo, 'log', status?.oid, status?.ahead, status?.behind],
    queryFn: () => api<{ head: string; commits: Commit[]; truncated: boolean }>(`/api/git/log?${q({ repo })}`),
    enabled: !!status,
    placeholderData: (prev) => prev,
  })

export const useFileDiff = (repo: string, f: GitFile | undefined) =>
  useQuery({
    queryKey: ['git', repo, 'diff', f?.path, f?.oldPath, f?.untracked],
    queryFn: () => api<Diff>(`/api/git/diff?${q({ repo, path: f!.path, old: f!.oldPath, untracked: f!.untracked ? '1' : undefined })}`),
    enabled: !!f,
    refetchInterval: 4_000,
  })

export const useCommitDiff = (repo: string, sha: string | undefined) =>
  useQuery({
    queryKey: ['git', repo, 'commit', sha],
    queryFn: () => api<Diff>(`/api/git/diff?${q({ repo, commit: sha })}`),
    enabled: !!sha,
    staleTime: Infinity,
  })

export function useGitAction(repo: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: GitActionBody) =>
      api<{ ok: true }>('/api/git/action', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ repo, ...body }) }),
    onSettled: () => qc.invalidateQueries({ queryKey: ['git', repo] }),
    // GitHub registers a pushed run after a few seconds.
    onSuccess: (_, body) => {
      if (body.action === 'push') setTimeout(() => void qc.invalidateQueries({ queryKey: ['git', repo, 'runs'] }), 4_000)
    },
  })
}

/** Claude or Codex writes a message from the picked files' diff. */
export const useCommitMessage = (repo: string) =>
  useMutation({
    mutationFn: ({ provider, paths }: { provider: Provider; paths: string[] }) =>
      api<{ summary: string; description: string }>('/api/git/message', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ repo, provider, paths }),
      }),
  })

export type RunStatus = 'queued' | 'in_progress' | 'completed' | 'waiting' | 'requested' | 'pending'
export type Run = {
  databaseId: number
  number: number
  attempt: number
  name: string
  workflowName: string
  displayTitle: string
  status: RunStatus
  conclusion: string
  event: string
  headBranch: string
  headSha: string
  createdAt: string
  startedAt: string
  updatedAt: string
  url: string
}
export type Step = { name: string; number: number; status: RunStatus; conclusion: string }
export type Job = { databaseId: number; name: string; status: RunStatus; conclusion: string; startedAt: string; completedAt: string; url: string; steps: Step[] }
export type RunDetail = { databaseId: number; status: RunStatus; conclusion: string; attempt: number; url: string; jobs: Job[] }
export type LogStep = { job: string; step: string; lines: string[]; cut: number }

export const isActive = (r: { status: RunStatus }) => r.status !== 'completed'

/** Workflow runs on a branch (or every branch). Polls fast while one is still going. */
export const useRuns = (repo: string | undefined, branch: string | undefined, every: number | false) =>
  useQuery({
    queryKey: ['git', repo, 'runs', branch ?? ''],
    queryFn: () => api<Run[]>(`/api/git/runs?${q({ repo, branch })}`),
    enabled: !!repo,
    retry: false,
    refetchInterval: (query) => (every === false ? false : query.state.data?.some(isActive) ? 5_000 : every),
  })

export const useRun = (repo: string, id: number | undefined) =>
  useQuery({
    queryKey: ['git', repo, 'run', id],
    queryFn: () => api<RunDetail>(`/api/git/run?${q({ repo, id: String(id) })}`),
    enabled: id !== undefined,
    refetchInterval: (query) => (query.state.data && !isActive(query.state.data) ? false : 5_000),
  })

export const useRunLog = (repo: string, id: number, enabled: boolean) =>
  useQuery({
    queryKey: ['git', repo, 'run-log', id],
    queryFn: () => api<{ steps: LogStep[]; truncated: boolean }>(`/api/git/run/log?${q({ repo, id: String(id) })}`),
    enabled,
    staleTime: Infinity,
  })

export type RunActionName = 'rerun' | 'rerun-failed' | 'cancel'

export function useRunAction(repo: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, action }: { id: number; action: RunActionName }) =>
      api<{ ok: true }>('/api/git/run/action', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ repo, id: String(id), action }),
      }),
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: ['git', repo, 'runs'] })
      void qc.invalidateQueries({ queryKey: ['git', repo, 'run'] })
    },
  })
}

export type PullState = 'open' | 'merged' | 'closed'
export type Pull = { number: number; title: string; body: string; state: PullState; draft: boolean; url: string; author: string; updatedAt: string }
export type PullPage = { items: Pull[]; page: number; pages: number; base: string }

/** One page of ten PRs in a state. Fetched on demand: GitHub search is rate limited, so it never polls. */
export const usePulls = (repo: string, state: PullState, page: number) =>
  useQuery({
    queryKey: ['git', repo, 'pulls', state, page],
    queryFn: () => api<PullPage>(`/api/git/pulls?${q({ repo, state, page: String(page) })}`),
    retry: false,
    staleTime: 30_000,
    // Paging keeps the old page up while the next loads; a new state starts from skeletons.
    placeholderData: (prev, prevQuery) => (prevQuery?.queryKey[3] === state ? prev : undefined),
  })

export type NewPull = { head: string; base: string; create: boolean; title: string; body: string }

export function useCreatePull(repo: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: NewPull) =>
      api<{ url: string }>('/api/git/pulls', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ repo, ...body }) }),
    onSettled: () => qc.invalidateQueries({ queryKey: ['git', repo] }),
    // GitHub search indexes a new PR a few seconds late.
    onSuccess: () => setTimeout(() => void qc.invalidateQueries({ queryKey: ['git', repo, 'pulls'] }), 5_000),
  })
}

/** Claude or Codex writes a PR title and body from what `head` (HEAD when unset) adds on top of `base`. */
export const usePullMessage = (repo: string) =>
  useMutation({
    mutationFn: ({ provider, base, head }: { provider: Provider; base: string; head?: string }) =>
      api<{ summary: string; description: string }>('/api/git/pulls/message', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ repo, provider, base, head }),
      }),
  })
