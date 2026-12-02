import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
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

/** No file watchers: status polls while the Git tab is in view. */
export const useStatus = (repo: string | undefined, live: boolean) =>
  useQuery({
    queryKey: ['git', repo, 'status'],
    queryFn: () => api<GitStatus>(`/api/git/status?${q({ repo })}`),
    enabled: !!repo,
    refetchInterval: live ? 4_000 : false,
  })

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
