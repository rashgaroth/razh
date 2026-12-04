import { folderTags } from '../../app'
import { chooseFolder, complete, findFiles, listDir, places, setPinned } from '../../fs/browse'
import { fileInfo, reveal, serveFile, trashMedia } from '../../fs/media'
import { isTagColor } from '../../fs/tags'
import { body, errorMessage, json, type Route } from '../respond'
import { isDir } from '../validate'

/** Media files the agent made, and the folder picker, `@path` search and pinned places. */
export const fileRoutes: Route = async (req, url) => {
  const { method } = req
  const { pathname, searchParams } = url

  if (method === 'GET' && pathname === '/api/files') return serveFile(searchParams.get('path') ?? '', searchParams.has('v'))
  if (method === 'GET' && pathname === '/api/files/info') return json(await fileInfo(searchParams.get('path') ?? ''))
  if (method === 'POST' && pathname === '/api/files/reveal') {
    const path = (await body<{ path?: unknown }>(req))?.path
    const ok = typeof path === 'string' && (await reveal(path))
    return ok ? json({ ok }) : json({ error: 'No media file at this path.' }, 404)
  }
  if (method === 'POST' && pathname === '/api/files/trash') {
    const path = (await body<{ path?: unknown }>(req))?.path
    if (typeof path !== 'string') return json({ error: 'Invalid body.' }, 400)
    try {
      return (await trashMedia(path)) ? json({ ok: true }) : json({ error: 'No media file at this path.' }, 404)
    } catch (err) {
      return json({ error: errorMessage(err) }, 400)
    }
  }

  if (method === 'GET' && pathname === '/api/fs/places') return json(await places())
  if (method === 'GET' && pathname === '/api/fs/files') {
    const cwd = searchParams.get('cwd') ?? ''
    if (!cwd.startsWith('/') || !isDir(cwd)) return json({ error: 'No folder at this path.' }, 400)
    return json(await findFiles(cwd, (searchParams.get('q') ?? '').slice(0, 200)))
  }
  if (method === 'GET' && pathname === '/api/fs/complete') return json(await complete(searchParams.get('q') ?? ''))
  if (method === 'GET' && pathname === '/api/fs/list') {
    try {
      return json(await listDir(searchParams.get('path') ?? '~'))
    } catch {
      return json({ error: 'Folder not found.' }, 404)
    }
  }
  if (method === 'POST' && pathname === '/api/fs/choose') {
    const start = (await body<{ start?: unknown }>(req))?.start
    try {
      const path = await chooseFolder(typeof start === 'string' ? start : undefined)
      return json(path ? { path } : { cancelled: true })
    } catch (err) {
      return json({ error: errorMessage(err) }, 500)
    }
  }
  if (method === 'POST' && pathname === '/api/fs/pin') {
    const b = await body<{ path?: unknown; pinned?: unknown }>(req)
    if (typeof b?.path !== 'string' || typeof b.pinned !== 'boolean') return json({ error: 'Invalid body.' }, 400)
    await setPinned(b.path, b.pinned)
    return json({ ok: true })
  }

  if (method === 'GET' && pathname === '/api/fs/tags') return json(folderTags.all())
  if (method === 'POST' && pathname === '/api/fs/tags') {
    const b = await body<{ path?: unknown; color?: unknown }>(req)
    if (typeof b?.path !== 'string' || !b.path.startsWith('/') || b.path.length > 4096 || (b.color !== null && !isTagColor(b.color)))
      return json({ error: 'Invalid body.' }, 400)
    return json(folderTags.set(b.path, b.color))
  }

  return undefined
}
