import { join } from 'node:path'
import { guard } from '../app'
import { DIST } from '../config'

/** The built app from `dist/`; unknown paths fall back to index.html for client-side routing. */
export async function serveStatic(req: Request, url: URL): Promise<Response> {
  const denied = guard.check(req, { needsToken: false })
  if (denied) return denied

  const path = url.pathname === '/' ? '/index.html' : url.pathname
  let file = Bun.file(join(DIST, path))
  if (path.includes('..') || !(await file.exists())) file = Bun.file(join(DIST, 'index.html'))

  // No other page may frame the app; its cookie is SameSite=Strict, but framing
  // it at all serves no purpose here.
  const headers = new Headers({ 'content-type': file.type, 'x-frame-options': 'DENY' })
  if (guard.mayIssueToken(req)) headers.set('set-cookie', guard.tokenCookie)
  return new Response(file, { headers })
}
