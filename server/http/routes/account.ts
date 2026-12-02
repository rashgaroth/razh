import { limits, runner, runners, codex } from '../../app'
import { cancelLogin, loginState, startLogin } from '../../account/login'
import { body, json, type Route } from '../respond'
import { isProvider } from '../validate'

/** Plan usage limits, and signing back in to Claude Code or Codex. */
export const accountRoutes: Route = async (req, url) => {
  if (req.method === 'GET' && url.pathname === '/api/limits') return json(await limits.read())

  if (url.pathname === '/api/login') {
    const provider = req.method === 'GET' ? url.searchParams.get('provider') : (await body<{ provider?: unknown }>(req))?.provider
    if (!isProvider(provider)) return json({ error: 'Unknown provider.' }, 400)
    if (req.method === 'GET') return json(loginState(provider))
    if (req.method === 'DELETE') {
      cancelLogin(provider)
      return json({ ok: true })
    }
    if (req.method === 'POST')
      return json(
        await startLogin(provider, () => {
          // Idle runs still hold the old credentials; the next message starts them fresh.
          const active = runners[provider]
          for (const [id, s] of Object.entries(active.statuses())) {
            if (s === 'running' || s === 'waiting') continue
            if (provider === 'claude') runner.stop(id)
            else codex.release(id)
          }
        }),
      )
  }

  return undefined
}
