import { renameSession, type PermissionMode } from '@anthropic-ai/claude-agent-sdk'
import { codex, codexThreads, contextScanner, limits, runner, schedules, todos } from '../../app'
import { supportedCommands, supportedModels } from '../../claude/cli'
import type { RunStatus } from '../../claude/runner'
import { isLiveElsewhere, listAllSessions, manageSession, readSessionMessages, readSubagentMessages, resetSession } from '../../claude/sessions'
import type { Mode as CodexMode } from '../../codex/runner'
import { codexWindow } from '../../codex/window'
import { getImage } from '../../core/images'
import { driven } from '../../events'
import { body, errorMessage, json, type Route } from '../respond'
import { isCodexEffort, isDir, isProvider, MODES, UUID, type Provider } from '../validate'

/** Sessions of both agents: the list, history, context, images, and what can be done to one. */
export const sessionRoutes: Route = async (req, url) => {
  const { method } = req
  const { pathname } = url

  if (method === 'GET' && pathname === '/api/sessions') {
    const statuses: Record<string, RunStatus> = { ...runner.statuses(), ...codex.statuses() }
    const flags = { ...runner.flags(), ...codex.flags() }
    const [claudeRows, codexRows] = await Promise.all([listAllSessions(), codexThreads.list()])
    const rows = [...claudeRows.map((s) => ({ ...s, provider: 'claude' as const })), ...codexRows]
    rows.sort((a, b) => b.lastModified - a.lastModified)
    // Runs a schedule started live on the Schedules page, not in the session list.
    const scheduled = schedules.runSessions()
    return json(
      rows.map((s) => {
        const runStatus = statuses[s.sessionId]
        const flagged = scheduled.has(s.sessionId) ? { ...s, scheduled: true } : s
        const row = driven.has(s.sessionId) ? { ...flagged, razh: true } : flagged
        // Our own runs spawn a CLI process too; only foreign processes count as "live elsewhere".
        return runStatus ? { ...row, livePid: undefined, runStatus, ...flags[s.sessionId] } : row
      }),
    )
  }

  if (method === 'POST' && pathname === '/api/sessions/reset') {
    const sessionId = (await body<{ sessionId?: unknown }>(req))?.sessionId
    if (typeof sessionId !== 'string' || !UUID.test(sessionId)) return json({ error: 'Invalid request.' }, 400)
    // Never under a writer: a terminal's copy or a turn in progress would write the old conversation back.
    if (await isLiveElsewhere(sessionId)) return json({ error: 'It is open in a terminal; close it there first.' }, 409)
    const status = runner.statuses()[sessionId]
    if (status === 'running' || status === 'waiting') return json({ error: 'Stop this turn first, then reset.' }, 409)
    runner.stop(sessionId)
    try {
      const done = await resetSession(sessionId)
      // The stopped CLI may still write to the id as it shuts down, leaving a transcript with no folder in it.
      if (done.cwd) runner.knowFolder(sessionId, done.cwd)
      // The chat starts over, so what it left for the user to do goes with it.
      todos.clear(sessionId)
      return json(done)
    } catch (err) {
      return json({ error: errorMessage(err) }, 404)
    }
  }

  if (method === 'POST' && pathname === '/api/sessions/remote') {
    const b = await body<{ sessionId?: unknown; enabled?: unknown; name?: unknown }>(req)
    const sessionId = b?.sessionId
    if (typeof sessionId !== 'string' || !UUID.test(sessionId) || typeof b?.enabled !== 'boolean') return json({ error: 'Invalid request.' }, 400)
    // A terminal holding the session would be a second writer next to the run Remote Control needs.
    if (b.enabled && (await isLiveElsewhere(sessionId))) return json({ error: 'It is open in a terminal; close it there first.' }, 409)
    const name = typeof b.name === 'string' ? b.name.replace(/\s+/g, ' ').trim().slice(0, 80) || undefined : undefined
    try {
      return json({ url: await runner.remoteControl(sessionId, b.enabled, name) })
    } catch (err) {
      return json({ error: errorMessage(err) }, 502)
    }
  }

  if (method === 'POST' && pathname === '/api/sessions/rename') {
    const b = await body<{ sessionId?: unknown; provider?: unknown; title?: unknown }>(req)
    // One line: a title never carries newlines or runs of spaces.
    const title = typeof b?.title === 'string' ? b.title.replace(/\s+/g, ' ').trim() : ''
    const sessionId = b?.sessionId
    if (typeof sessionId !== 'string' || !UUID.test(sessionId) || !isProvider(b?.provider) || !title || title.length > 200)
      return json({ error: 'Invalid request.' }, 400)
    // Claude appends a custom-title line to the transcript, safe beside a CLI that is writing it; Codex stores the name itself.
    if (b.provider === 'codex') await codexThreads.rename(sessionId, title)
    else await renameSession(sessionId, title)
    return json({ title })
  }

  if (method === 'POST' && pathname === '/api/sessions/manage') {
    const b = await body<{ action?: unknown; items?: unknown }>(req)
    const action = b?.action
    const items = b?.items
    if (
      (action !== 'archive' && action !== 'unarchive' && action !== 'delete') ||
      !Array.isArray(items) ||
      items.length === 0 ||
      items.length > 1000 ||
      !items.every((i) => typeof i?.sessionId === 'string' && UUID.test(i.sessionId) && isProvider(i.provider))
    )
      return json({ error: 'Invalid request.' }, 400)

    // A session that is running here or open in a terminal is never touched: its CLI is still writing the transcript.
    const statuses: Record<string, string> = { ...runner.statuses(), ...codex.statuses() }
    const liveElsewhere = new Set((await listAllSessions()).filter((s) => s.livePid !== undefined).map((s) => s.sessionId))
    const done: string[] = []
    const skipped: { sessionId: string; reason: string }[] = []
    for (const { sessionId, provider } of items as { sessionId: string; provider: Provider }[]) {
      const status = statuses[sessionId]
      if (status === 'running' || status === 'waiting') {
        skipped.push({ sessionId, reason: 'It is running here.' })
        continue
      }
      if (liveElsewhere.has(sessionId)) {
        skipped.push({ sessionId, reason: 'It is open in a terminal.' })
        continue
      }
      try {
        if (provider === 'codex') {
          codex.release(sessionId) // an idle run still holds the writer lock
          await codexThreads.manage(sessionId, action)
        } else {
          runner.stop(sessionId)
          await manageSession(sessionId, action)
        }
        done.push(sessionId)
      } catch (err) {
        skipped.push({ sessionId, reason: errorMessage(err) })
      }
    }
    return json({ done, skipped })
  }

  const context = pathname.match(/^\/api\/sessions\/([0-9a-f-]{36})\/context$/)
  if (method === 'GET' && context) {
    const id = context[1]
    if (url.searchParams.get('provider') === 'codex') {
      const window = await codexWindow(id)
      return json({ shells: [], foreground: [], artifacts: [], window })
    }
    const live = id in runner.statuses() || (await isLiveElsewhere(id))
    const { shells, foreground, artifacts, usage } = await contextScanner.list(id, live)
    const size = usage?.model ? await limits.claudeWindow(usage.model) : undefined
    return json({ shells, foreground, artifacts, window: usage && size ? { used: usage.used, size, model: usage.model, compacted: usage.compacted } : undefined })
  }

  const messages = pathname.match(/^\/api\/sessions\/([0-9a-f-]{36})\/messages$/)
  if (method === 'GET' && messages) {
    const provider = url.searchParams.get('provider') ?? 'claude'
    if (!isProvider(provider)) return json({ error: 'Unknown provider.' }, 400)
    return json(provider === 'codex' ? await codexThreads.history(messages[1]) : await readSessionMessages(messages[1]))
  }

  // A subagent's id becomes a file name inside the SDK, so only its own short id shape is let through.
  const agent = pathname.match(/^\/api\/sessions\/([0-9a-f-]{36})\/agents\/([\w-]{1,64})\/messages$/)
  if (method === 'GET' && agent) {
    const list = await readSubagentMessages(agent[1], agent[2])
    return list.length ? json(list) : json({ error: 'No transcript for this agent yet.' }, 404)
  }

  const image = pathname.match(/^\/api\/images\/([0-9a-f]{32})$/)
  if (method === 'GET' && image) {
    const hit = getImage(image[1])
    if (!hit) return json({ error: 'Image not loaded. Open its session again.' }, 404)
    return new Response(hit.bytes, {
      headers: {
        'content-type': hit.mediaType,
        'x-content-type-options': 'nosniff',
        // Content-addressed: the bytes behind an id never change.
        'cache-control': 'private, max-age=31536000, immutable',
      },
    })
  }

  if (method === 'GET' && pathname === '/api/codex/models') {
    try {
      return json(await codexThreads.models())
    } catch (err) {
      return json({ error: err instanceof Error ? err.message : 'Codex is unavailable.' }, 503)
    }
  }

  if (method === 'POST' && pathname === '/api/codex/threads') {
    const b = await body<{ cwd?: unknown; model?: unknown; effort?: unknown; permissionMode?: unknown }>(req)
    if (
      typeof b?.cwd !== 'string' ||
      !b.cwd.startsWith('/') ||
      !isDir(b.cwd) ||
      !MODES.includes(b.permissionMode as PermissionMode) ||
      (b.model !== undefined && (typeof b.model !== 'string' || b.model.length > 100)) ||
      !isCodexEffort(b.effort)
    )
      return json({ error: 'Invalid new session options.' }, 400)
    const id = await codex.createThread({
      cwd: b.cwd,
      model: b.model as string | undefined,
      effort: b.effort as string | undefined,
      mode: b.permissionMode as CodexMode,
    })
    codexThreads.invalidate()
    return json({ sessionId: id })
  }

  if (method === 'GET' && pathname === '/api/models') return json(await supportedModels())

  if (method === 'GET' && pathname === '/api/commands') {
    const sessionId = url.searchParams.get('sessionId') ?? ''
    const cwd = url.searchParams.get('cwd') ?? ''
    const live = UUID.test(sessionId) ? runner.commands(sessionId) : undefined
    if (live) return json(await live)
    if (!cwd.startsWith('/') || !isDir(cwd)) return json({ error: 'No folder at this path.' }, 400)
    return json(await supportedCommands(cwd))
  }

  return undefined
}
