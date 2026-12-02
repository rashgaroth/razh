import { gh, ghRepo } from './actions'
import { branchName, git, remoteOf } from './repo'

/**
 * Pull requests for the Git tab, through the `gh` CLI and the user's own
 * login, like the Actions runs: RAZH stores no token.
 */

const PER_PAGE = 10
const WRITE_MS = 60_000
// GitHub search returns at most 1,000 results.
const MAX_PAGES = 1000 / PER_PAGE

export const PULL_STATES = ['open', 'merged', 'closed'] as const
export type PullState = (typeof PULL_STATES)[number]
export type Pull = { number: number; title: string; body: string; state: PullState; draft: boolean; url: string; author: string; updatedAt: string }

const FILTER: Record<PullState, string> = { open: 'is:open', merged: 'is:merged', closed: 'is:closed is:unmerged' }

type SearchItem = {
  number: number
  title: string
  body?: string | null
  state: 'open' | 'closed'
  draft?: boolean
  html_url: string
  user?: { login?: string } | null
  updated_at: string
  pull_request?: { merged_at?: string | null }
}

export function toPull(i: SearchItem): Pull {
  const state: PullState = i.state === 'open' ? 'open' : i.pull_request?.merged_at ? 'merged' : 'closed'
  return {
    number: i.number,
    title: i.title,
    body: i.body ?? '',
    state,
    draft: !!i.draft,
    url: i.html_url,
    author: i.user?.login ?? '',
    updatedAt: i.updated_at,
  }
}

function pageOf(v: unknown) {
  const n = typeof v === 'string' ? Number(v) : v
  if (typeof n !== 'number' || !Number.isInteger(n) || n < 1 || n > MAX_PAGES) throw new Error('Invalid page.')
  return n
}

/** The branch a PR goes into by default: the remote's HEAD, else `main`. */
async function defaultBase(repo: string) {
  const out = await git(['symbolic-ref', '--short', `refs/remotes/${await remoteOf(repo)}/HEAD`], repo, { ok: [0, 1, 128] }).catch(() => '')
  return out.trim().replace(/^[^/]+\//, '') || 'main'
}

/**
 * One page of the repo's PRs in a state, most recently updated first.
 * ponytail: search allows 30 requests a minute; fine with no polling. Move to
 * GraphQL `pullRequests(states:)` if the tab ever polls.
 */
export async function pulls(repo: string, state: unknown, page: unknown) {
  if (!PULL_STATES.includes(state as PullState)) throw new Error('Invalid state.')
  const n = pageOf(page)
  const name = await ghRepo(repo)
  const q = `repo:${name} is:pr ${FILTER[state as PullState]}`
  const [out, base] = await Promise.all([
    gh(['api', '-X', 'GET', 'search/issues', '-f', `q=${q}`, '-f', 'sort=updated', '-f', 'order=desc', '-f', `per_page=${PER_PAGE}`, '-f', `page=${n}`], repo),
    defaultBase(repo),
  ])
  const res = JSON.parse(out) as { total_count: number; items: SearchItem[] }
  return { items: res.items.map(toPull), page: n, pages: Math.min(MAX_PAGES, Math.ceil(res.total_count / PER_PAGE)), base }
}

function text(v: unknown, max: number, what: string, required = false) {
  const s = typeof v === 'string' ? v.trim() : ''
  if ((required && !s) || s.length > max) throw new Error(`Invalid ${what}.`)
  return s
}

/**
 * Opens a PR from `head` into `base`. A new head is branched from HEAD first,
 * carrying any uncommitted changes like a branch switch does. The head is
 * pushed before gh opens the PR; gh's own refusal comes back as the error.
 */
export async function createPull(repo: string, body: Record<string, unknown>) {
  const head = await branchName(repo, body.head)
  const base = await branchName(repo, body.base)
  if (head === base) throw new Error('Pick a different branch to merge into.')
  const title = text(body.title, 256, 'title', true)
  const description = text(body.body, 65_536, 'description')
  const name = await ghRepo(repo)
  const w = { write: true, timeout: WRITE_MS }
  if (body.create === true) await git(['switch', '-c', head], repo, w)
  await git(['push', '-u', await remoteOf(repo), head], repo, w)
  const out = await gh(['pr', 'create', '-R', name, '--base', base, '--head', head, '--title', title, '--body', description], repo, WRITE_MS)
  return { url: out.trim().split('\n').pop() ?? '' }
}
