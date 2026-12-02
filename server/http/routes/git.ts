import { isAbsolute } from 'node:path'
import { failedLog, run, runAction, runs } from '../../git/actions'
import { commitMessage, prMessage } from '../../git/message'
import { createPull, pulls } from '../../git/pulls'
import * as repos from '../../git/repo'
import { body, errorMessage, json, type Route } from '../respond'
import { isDir, isProvider } from '../validate'

/** The Git tab: reads by query string, changes by POST. Git's and gh's refusals come back as 400 with their own words. */
export const gitRoutes: Route = async (req, url) => {
  const { method } = req
  const { pathname } = url
  if (!pathname.startsWith('/api/git/')) return undefined
  const q = (k: string) => url.searchParams.get(k)
  const repo = q('repo') ?? ''
  try {
    if (method === 'GET') {
      switch (pathname) {
        case '/api/git/repos': {
          const cwd = q('cwd') ?? ''
          if (!isAbsolute(cwd) || !isDir(cwd)) return json({ error: 'No folder at this path.' }, 400)
          return json(await repos.repos(cwd))
        }
        case '/api/git/status':
          return json(await repos.status(repo))
        case '/api/git/branches':
          return json(await repos.branches(repo))
        case '/api/git/log':
          return json(await repos.log(repo))
        case '/api/git/diff':
          return json(await repos.diff(repo, { path: q('path'), old: q('old'), untracked: q('untracked') === '1', commit: q('commit') }))
        case '/api/git/runs':
          return json(await runs(repo, q('branch')))
        case '/api/git/run':
          return json(await run(repo, q('id')))
        case '/api/git/run/log':
          return json(await failedLog(repo, q('id')))
        case '/api/git/pulls':
          return json(await pulls(repo, q('state'), q('page')))
      }
    }

    if (method === 'POST') {
      const b = await body(req)
      if (typeof b?.repo !== 'string') return json({ error: 'Invalid request.' }, 400)
      switch (pathname) {
        case '/api/git/action':
          await repos.action(b.repo, b)
          return json({ ok: true })
        case '/api/git/message':
          if (!isProvider(b.provider)) return json({ error: 'Invalid request.' }, 400)
          return json(await commitMessage(b.repo, b.paths, b.provider))
        case '/api/git/run/action':
          await runAction(b.repo, b.id, b.action)
          return json({ ok: true })
        case '/api/git/pulls':
          return json(await createPull(b.repo, b))
        case '/api/git/pulls/message':
          if (!isProvider(b.provider)) return json({ error: 'Invalid request.' }, 400)
          return json(await prMessage(b.repo, b.base, b.head, b.provider))
      }
    }
  } catch (err) {
    return json({ error: errorMessage(err) }, 400)
  }
  return json({ error: 'Not found' }, 404)
}
