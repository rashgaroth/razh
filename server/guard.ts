import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

/**
 * Local-only access guard.
 *
 * The server can drive agents that run shell commands, so an API request has to
 * look like it came from this app in a browser:
 *  - Host must be a loopback name on an allowed port (blocks DNS rebinding).
 *  - Origin, when present, must be one of our own origins (blocks other sites).
 *  - A per-install token cookie must be present on API and WebSocket requests.
 *
 * This stops other websites, not other local processes. Any process that can
 * reach the loopback port can request the page with `Sec-Fetch-Site: none`, be
 * handed the cookie, and then call the API. The token is a same-origin marker,
 * not a local secret; see the Security model section of the README.
 */

export const APP_DIR = join(homedir(), '.razh')
const TOKEN_FILE = join(APP_DIR, 'token')
const COOKIE = 'razh_token'

function loadToken(): string {
  mkdirSync(APP_DIR, { recursive: true, mode: 0o700 })
  try {
    const existing = readFileSync(TOKEN_FILE, 'utf8').trim()
    if (existing.length >= 32) return existing
  } catch {
    // First run: fall through and create a token.
  }
  const token = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('hex')
  writeFileSync(TOKEN_FILE, token, { mode: 0o600 })
  return token
}

const TOKEN = loadToken()

export function createGuard(ports: number[]) {
  const hosts = new Set(ports.flatMap((p) => [`127.0.0.1:${p}`, `localhost:${p}`]))
  const origins = new Set([...hosts].map((h) => `http://${h}`))

  function hostOk(req: Request) {
    return hosts.has(req.headers.get('host') ?? '')
  }

  function originOk(req: Request) {
    const origin = req.headers.get('origin')
    return origin === null || origins.has(origin)
  }

  function tokenOk(req: Request) {
    const cookie = req.headers.get('cookie') ?? ''
    return cookie.split(/;\s*/).some((c) => c === `${COOKIE}=${TOKEN}`)
  }

  /** Only hand out the cookie to top-level or same-origin loads of our own pages. */
  function mayIssueToken(req: Request) {
    const site = req.headers.get('sec-fetch-site')
    return hostOk(req) && originOk(req) && (site === 'same-origin' || site === 'none')
  }

  const tokenCookie = `${COOKIE}=${TOKEN}; Path=/; HttpOnly; SameSite=Strict; Max-Age=31536000`

  return {
    /** Returns a rejection response, or null when the request may proceed. */
    check(req: Request, { needsToken }: { needsToken: boolean }): Response | null {
      if (!hostOk(req)) return new Response('Forbidden host', { status: 403 })
      if (!originOk(req)) return new Response('Forbidden origin', { status: 403 })
      if (needsToken && !tokenOk(req)) return new Response('Unauthorized', { status: 401 })
      return null
    },
    mayIssueToken,
    tokenCookie,
  }
}
