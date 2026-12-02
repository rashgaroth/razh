import { homedir } from 'node:os'
import { isAbsolute, join } from 'node:path'
import { renameSession, type PermissionMode } from '@anthropic-ai/claude-agent-sdk'
import type { ServerWebSocket } from 'bun'
import { statSync } from 'node:fs'
import { chooseFolder, complete, findFiles, listDir, places, setPinned, supportedCommands, supportedModels } from './fs'
import { createCodexRpc } from './codex/rpc'
import { createCodexRunner, type Mode as CodexMode } from './codex/runner'
import { createCodexThreads } from './codex/threads'
import { createGuard } from './guard'
import { createLedger } from './ledger'
import { createRunner, EFFORTS, type Attachment, type Effort, type RunStatus, type ServerEvent } from './runner'
import { endStray, isLiveElsewhere, listAllSessions, manageSession, readSessionMessages, resetSession, strays } from './sessions'
import { createContextScanner } from './sessionContext'
import { createLimits } from './limits'
import { cancelLogin, loginState, startLogin } from './login'
import { codexWindow } from './codex/window'
import { getImage, SAFE_TYPES } from './images'
import { fileInfo, reveal, serveFile, trashMedia } from './files'
import * as gitRepo from './git'
import { commitMessage, prMessage } from './commitMessage'
import { failedLog, run as actionRun, runAction, runs as actionRuns } from './actions'
import { createPull, pulls } from './pulls'
import { createCodexIndexer } from './usage/codexIndexer'
import { createIndexer } from './usage/indexer'
import { sessionUsage, usageReport } from './usage/report'
import {
  claudeAction,
  claudeMcp,
  codexMcp,
  mcpPlaces,
  removeMcp,
  removeMcpEverywhere,
  removeSkill,
  revealSkill,
  scanSkills,
  skillFile,
  uninstallPlugin,
  type McpAction,
} from './tools'

const PORT = Number(process.env.RAZH_PORT ?? 4317)
const VITE_PORT = 4318
const DIST = join(import.meta.dir, '..', 'dist')
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const MODES: PermissionMode[] = ['default', 'acceptEdits', 'plan', 'bypassPermissions']
const MAX_PROMPT = 200_000
const PROVIDERS = ['claude', 'codex'] as const
type Provider = (typeof PROVIDERS)[number]
const isProvider = (v: unknown): v is Provider => PROVIDERS.includes(v as Provider)
/** Codex effort names come from model/list, so only their shape is checked. */
const isCodexEffort = (v: unknown) => v === undefined || (typeof v === 'string' && /^[a-z]{1,16}$/.test(v))
/** Aliases (`opus`, `opus[1m]`), full ids and Codex model names. */
const MODEL_NAME = /^[\w.:[\]-]{1,100}$/
const isClaudeEffort = (v: unknown) => v === undefined || EFFORTS.includes(v as Effort)
const isAnswers = (v: unknown) =>
  v === undefined ||
  (typeof v === 'object' &&
    v !== null &&
    Object.keys(v).length <= 10 &&
    Object.values(v).every((a) => Array.isArray(a) && a.length <= 10 && a.every((s) => typeof s === 'string' && s.length <= 10_000)))

const MB = 1024 * 1024
const MAX_ATTACHMENTS = 10
/** Decoded size limits: the API's own image limit, a sane PDF size, and a cap per message. */
const MAX_IMAGE = 5 * MB
const MAX_PDF = 10 * MB
const MAX_ATTACHED = 24 * MB
const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/

/** Checks attachments sent over the socket; returns them typed, or undefined when any is invalid. */
function validAttachments(v: unknown, provider: Provider): Attachment[] | undefined {
  if (v === undefined) return []
  if (!Array.isArray(v) || v.length > MAX_ATTACHMENTS) return undefined
  let total = 0
  for (const a of v) {
    if (typeof a !== 'object' || a === null) return undefined
    const { kind, name, mediaType, data } = a as Record<string, unknown>
    if (typeof name !== 'string' || name.length > 255 || typeof data !== 'string' || !BASE64.test(data)) return undefined
    const bytes = Math.floor((data.length * 3) / 4)
    total += bytes
    if (kind === 'image' && (!SAFE_TYPES.has(mediaType as string) || bytes > MAX_IMAGE)) return undefined
    // Codex takes images only.
    if (kind === 'pdf' && (provider !== 'claude' || mediaType !== 'application/pdf' || bytes > MAX_PDF)) return undefined
    if (kind !== 'image' && kind !== 'pdf') return undefined
  }
  return total > MAX_ATTACHED ? undefined : (v as Attachment[])
}

const guard = createGuard([PORT, VITE_PORT])
const usage = createIndexer()
const codexUsage = createCodexIndexer(usage.db)
void usage.run().then(() => codexUsage.run())

/** Re-indexes appended transcript bytes at most every 10s; an incremental pass takes milliseconds. */
async function freshUsage() {
  if (!usage.progress.lastRun || Date.now() - usage.progress.lastRun > 10_000) {
    await usage.run()
    await codexUsage.run()
  }
}

const json = (data: unknown, status = 200) => Response.json(data, { status })

const topic = (sessionId: string) => `s:${sessionId}`

const driven = createLedger()
/** Each running turn's start and current phase, so a view opened midway shows what is going on and for how long. */
const turns = new Map<string, { since: number; phase: Extract<ServerEvent, { type: 'phase' }>['phase']; tool?: string; retry?: Extract<ServerEvent, { type: 'phase' }>['retry'] }>()

function publish(sessionId: string, event: ServerEvent) {
  // Every run here, Claude's or Codex's, reports a status first: that marks the session as RAZH's.
  if (event.type === 'status') driven.add(sessionId)
  if (event.type === 'status' && event.status === 'running' && !turns.has(sessionId)) turns.set(sessionId, { since: Date.now(), phase: 'thinking' })
  if (event.type === 'status' && (event.status === 'idle' || event.status === 'error')) turns.delete(sessionId)
  if (event.type === 'phase') {
    const turn = turns.get(sessionId)
    if (turn) Object.assign(turn, { phase: event.phase, tool: event.tool, retry: event.retry })
  }
  const data = JSON.stringify(event)
  server.publish(topic(sessionId), data)
  // Status changes also go to everyone, so list badges stay current.
  if (event.type === 'status') server.publish('all', data)
}

const runner = createRunner(publish)
// Codex starts on first use, so a Mac without Codex still runs the Claude side. The shared
// app-server serves listing, history and models; each running thread gets its own (see codex/runner.ts).
const codexRpc = createCodexRpc()
const codex = createCodexRunner(() => createCodexRpc(), publish)
const contextScanner = createContextScanner()
const codexThreads = createCodexThreads(codexRpc)
const limits = createLimits(codexRpc)
const runners = { claude: runner, codex }

// The dev runner (server/dev.ts) asks before it restarts, so a turn in progress or a question waiting on the user is not cut off.
process.on('message', () => {
  const busy = Object.values({ ...runner.statuses(), ...codex.statuses() }).filter((s) => s === 'running' || s === 'waiting').length
  process.send?.({ busy })
})

async function api(req: Request, url: URL): Promise<Response> {
  if (req.method === 'GET' && url.pathname === '/api/session') {
    // Same-origin bootstrap call from the dev server; issues the token cookie.
    if (!guard.mayIssueToken(req)) return new Response('Forbidden', { status: 403 })
    return new Response(null, { status: 204, headers: { 'set-cookie': guard.tokenCookie } })
  }

  const denied = guard.check(req, { needsToken: true })
  if (denied) return denied

  if (req.method === 'GET' && url.pathname === '/api/sessions') {
    const statuses: Record<string, RunStatus> = { ...runner.statuses(), ...codex.statuses() }
    const flags = { ...runner.flags(), ...codex.flags() }
    const [claudeRows, codexRows, stray] = await Promise.all([listAllSessions(), codexThreads.list(), reapStrays()])
    // A stray still finishing its turn reads as running here, which it is.
    for (const s of stray) if (s.busy && !statuses[s.sessionId]) statuses[s.sessionId] = 'running'
    const rows = [...claudeRows.map((s) => ({ ...s, provider: 'claude' as const })), ...codexRows]
    rows.sort((a, b) => b.lastModified - a.lastModified)
    return json(
      rows.map((s) => {
        const runStatus = statuses[s.sessionId]
        const row = driven.has(s.sessionId) ? { ...s, razh: true } : s
        // Our own runs spawn a CLI process too; only foreign processes count as "live elsewhere".
        return runStatus ? { ...row, livePid: undefined, runStatus, ...flags[s.sessionId] } : row
      }),
    )
  }

  if (req.method === 'POST' && url.pathname === '/api/sessions/reset') {
    const body = (await req.json().catch(() => null)) as { sessionId?: unknown } | null
    const sessionId = body?.sessionId
    if (typeof sessionId !== 'string' || !UUID.test(sessionId)) return json({ error: 'Invalid request.' }, 400)
    // Never under a writer: a terminal's copy or a turn in progress would write the old conversation back.
    if (await isLiveElsewhere(sessionId)) return json({ error: 'It is open in a terminal; close it there first.' }, 409)
    const status = runner.statuses()[sessionId]
    if (status === 'running' || status === 'waiting') return json({ error: 'Stop this turn first, then reset.' }, 409)
    runner.stop(sessionId)
    const stray = (await strays()).find((s) => s.sessionId === sessionId)
    if (stray) await endStray(stray.pid)
    try {
      return json(await resetSession(sessionId))
    } catch (err) {
      return json({ error: err instanceof Error ? err.message : String(err) }, 404)
    }
  }

  if (req.method === 'POST' && url.pathname === '/api/sessions/remote') {
    const body = (await req.json().catch(() => null)) as { sessionId?: unknown; enabled?: unknown; name?: unknown } | null
    const sessionId = body?.sessionId
    if (typeof sessionId !== 'string' || !UUID.test(sessionId) || typeof body?.enabled !== 'boolean') return json({ error: 'Invalid request.' }, 400)
    // A terminal holding the session would be a second writer next to the run Remote Control needs.
    if (body.enabled && (await isLiveElsewhere(sessionId))) return json({ error: 'It is open in a terminal; close it there first.' }, 409)
    const name = typeof body.name === 'string' ? body.name.replace(/\s+/g, ' ').trim().slice(0, 80) || undefined : undefined
    try {
      return json({ url: await runner.remoteControl(sessionId, body.enabled, name) })
    } catch (err) {
      return json({ error: err instanceof Error ? err.message : String(err) }, 502)
    }
  }

  if (req.method === 'POST' && url.pathname === '/api/sessions/rename') {
    const body = (await req.json().catch(() => null)) as { sessionId?: unknown; provider?: unknown; title?: unknown } | null
    // One line: a title never carries newlines or runs of spaces.
    const title = typeof body?.title === 'string' ? body.title.replace(/\s+/g, ' ').trim() : ''
    const sessionId = body?.sessionId
    if (typeof sessionId !== 'string' || !UUID.test(sessionId) || !isProvider(body?.provider) || !title || title.length > 200)
      return json({ error: 'Invalid request.' }, 400)
    // Claude appends a custom-title line to the transcript, safe beside a CLI that is writing it; Codex stores the name itself.
    if (body.provider === 'codex') await codexThreads.rename(sessionId, title)
    else await renameSession(sessionId, title)
    return json({ title })
  }

  if (req.method === 'POST' && url.pathname === '/api/sessions/manage') {
    const body = (await req.json().catch(() => null)) as { action?: unknown; items?: unknown } | null
    const action = body?.action
    const items = body?.items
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
    for (const s of await strays()) if (s.busy) statuses[s.sessionId] ??= 'running'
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
        skipped.push({ sessionId, reason: err instanceof Error ? err.message : String(err) })
      }
    }
    return json({ done, skipped })
  }

  const context = url.pathname.match(/^\/api\/sessions\/([0-9a-f-]{36})\/context$/)
  if (req.method === 'GET' && context) {
    const id = context[1]
    if (url.searchParams.get('provider') === 'codex') {
      const window = await codexWindow(id)
      return json({ shells: [], artifacts: [], window })
    }
    const live = id in runner.statuses() || (await isLiveElsewhere(id))
    const { shells, artifacts, usage } = await contextScanner.list(id, live)
    const size = usage?.model ? await limits.claudeWindow(usage.model) : undefined
    return json({ shells, artifacts, window: usage && size ? { used: usage.used, size, model: usage.model, compacted: usage.compacted } : undefined })
  }

  if (req.method === 'GET' && url.pathname === '/api/limits') {
    return json(await limits.read())
  }

  if (url.pathname === '/api/login') {
    const provider = req.method === 'GET' ? url.searchParams.get('provider') : ((await req.json().catch(() => null)) as { provider?: unknown } | null)?.provider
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

  const image = url.pathname.match(/^\/api\/images\/([0-9a-f]{32})$/)
  if (req.method === 'GET' && image) {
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

  const messages = url.pathname.match(/^\/api\/sessions\/([0-9a-f-]{36})\/messages$/)
  if (req.method === 'GET' && messages) {
    const provider = url.searchParams.get('provider') ?? 'claude'
    if (!isProvider(provider)) return json({ error: 'Unknown provider.' }, 400)
    return json(provider === 'codex' ? await codexThreads.history(messages[1]) : await readSessionMessages(messages[1]))
  }

  if (req.method === 'GET' && url.pathname === '/api/codex/models') {
    try {
      return json(await codexThreads.models())
    } catch (err) {
      return json({ error: err instanceof Error ? err.message : 'Codex is unavailable.' }, 503)
    }
  }
  if (req.method === 'POST' && url.pathname === '/api/codex/threads') {
    const body = (await req.json().catch(() => null)) as { cwd?: unknown; model?: unknown; effort?: unknown; permissionMode?: unknown } | null
    if (
      typeof body?.cwd !== 'string' ||
      !body.cwd.startsWith('/') ||
      !isDir(body.cwd) ||
      !MODES.includes(body.permissionMode as PermissionMode) ||
      (body.model !== undefined && (typeof body.model !== 'string' || body.model.length > 100)) ||
      !isCodexEffort(body.effort)
    )
      return json({ error: 'Invalid new session options.' }, 400)
    const id = await codex.createThread({
      cwd: body.cwd,
      model: body.model as string | undefined,
      effort: body.effort as string | undefined,
      mode: body.permissionMode as CodexMode,
    })
    codexThreads.invalidate()
    return json({ sessionId: id })
  }

  if (req.method === 'GET' && url.pathname === '/api/usage') {
    const range = url.searchParams.get('days')
    const days = range === 'all' || range === null ? null : Number(range)
    if (days !== null && (!Number.isInteger(days) || days < 1 || days > 3650)) return json({ error: 'Invalid range.' }, 400)
    const provider = url.searchParams.get('provider') ?? undefined
    if (provider !== undefined && !isProvider(provider)) return json({ error: 'Unknown provider.' }, 400)
    await freshUsage()
    return json(usageReport(usage.db, days, provider))
  }
  const perSession = url.pathname.match(/^\/api\/usage\/sessions\/([0-9a-f-]{36})$/)
  if (req.method === 'GET' && perSession) {
    await freshUsage()
    return json(sessionUsage(usage.db, perSession[1]))
  }
  if (req.method === 'GET' && url.pathname === '/api/models') return json(await supportedModels())
  if (req.method === 'GET' && url.pathname === '/api/fs/places') return json(await places())
  if (req.method === 'GET' && url.pathname === '/api/files') {
    return serveFile(url.searchParams.get('path') ?? '', url.searchParams.has('v'))
  }
  if (req.method === 'GET' && url.pathname === '/api/files/info') {
    return json(await fileInfo(url.searchParams.get('path') ?? ''))
  }
  if (req.method === 'POST' && url.pathname === '/api/files/reveal') {
    const body = (await req.json().catch(() => null)) as { path?: unknown } | null
    const ok = typeof body?.path === 'string' && (await reveal(body.path))
    return ok ? json({ ok }) : json({ error: 'No media file at this path.' }, 404)
  }
  if (req.method === 'POST' && url.pathname === '/api/files/trash') {
    const body = (await req.json().catch(() => null)) as { path?: unknown } | null
    if (typeof body?.path !== 'string') return json({ error: 'Invalid body.' }, 400)
    try {
      return (await trashMedia(body.path)) ? json({ ok: true }) : json({ error: 'No media file at this path.' }, 404)
    } catch (err) {
      return json({ error: err instanceof Error ? err.message : String(err) }, 400)
    }
  }
  if (req.method === 'GET' && url.pathname === '/api/fs/files') {
    const cwd = url.searchParams.get('cwd') ?? ''
    if (!cwd.startsWith('/') || !isDir(cwd)) return json({ error: 'No folder at this path.' }, 400)
    return json(await findFiles(cwd, (url.searchParams.get('q') ?? '').slice(0, 200)))
  }
  if (url.pathname.startsWith('/api/git/')) return gitRoute(req, url)
  if (req.method === 'GET' && url.pathname === '/api/mcp') {
    const ctx = toolsContext(url.searchParams.get('cwd'), url.searchParams.get('sessionId'))
    if (!ctx) return json({ error: 'No folder at this path.' }, 400)
    return json(await mcpList(ctx.cwd, ctx.live))
  }
  if (req.method === 'POST' && url.pathname === '/api/mcp/action') {
    const body = (await req.json().catch(() => null)) as Record<string, unknown> | null
    const ctx = toolsContext(body?.cwd, body?.sessionId)
    const { provider, name, action } = body ?? {}
    if (!ctx || (provider !== 'claude' && provider !== 'codex') || typeof name !== 'string' || !MCP_ACTIONS.includes(action as never))
      return text('Invalid request.', 400)
    try {
      if (provider === 'codex') {
        if (action !== 'remove') return text('Codex servers can only be removed here.', 400)
        if (!(await codexMcp()).some((s) => s.name === name)) return text('No Codex server by that name.', 404)
        await removeMcp('codex', name, 'codex', homedir())
      } else {
        // The name must be one this folder (or run) lists; its scope decides how it is removed.
        const entry = (await claudeMcp(ctx.cwd, ctx.live)).find((s) => s.name === name)
        if (!entry) return text('No server by that name here.', 404)
        if (action === 'remove') await removeMcp('claude', name, entry.scope, ctx.cwd)
        else if (action === 'remove-everywhere') {
          if (entry.plugin || entry.scope === 'claudeai') return text('This server is not removable here.', 400)
          await removeMcpEverywhere(name)
        } else if (action !== 'reconnect' && !ctx.project) return text('Pick a project to disable a server there.', 400)
        else await claudeAction(ctx.cwd, name, action as McpAction, ctx.live)
      }
    } catch (err) {
      return text(err instanceof Error ? err.message : String(err), 502)
    }
    return json(await mcpList(ctx.cwd, ctx.live))
  }
  if (req.method === 'GET' && url.pathname === '/api/skills') {
    const ctx = toolsContext(url.searchParams.get('cwd'), null)
    if (!ctx) return json({ error: 'No folder at this path.' }, 400)
    return json(await scanSkills({ cwd: ctx.project ? ctx.cwd : undefined }))
  }
  if (req.method === 'GET' && url.pathname === '/api/skills/file') {
    const content = await skillFile(url.searchParams.get('path') ?? '')
    return content === undefined ? json({ error: 'Not a listed skill.' }, 404) : json({ text: content })
  }
  if (req.method === 'POST' && url.pathname === '/api/skills/reveal') {
    const body = (await req.json().catch(() => null)) as { path?: unknown } | null
    return typeof body?.path === 'string' && revealSkill(body.path) ? json({ ok: true }) : json({ error: 'Not a listed skill.' }, 404)
  }
  if (req.method === 'POST' && url.pathname === '/api/skills/remove') {
    const body = (await req.json().catch(() => null)) as { path?: unknown } | null
    if (typeof body?.path !== 'string') return text('Invalid request.', 400)
    try {
      await removeSkill(body.path)
    } catch (err) {
      return text(err instanceof Error ? err.message : String(err), 400)
    }
    return json({ ok: true })
  }
  if (req.method === 'POST' && url.pathname === '/api/plugins/uninstall') {
    const body = (await req.json().catch(() => null)) as Record<string, unknown> | null
    const ctx = toolsContext(body?.cwd, null)
    if (!ctx || typeof body?.name !== 'string') return text('Invalid request.', 400)
    try {
      await uninstallPlugin(body.name, ctx.cwd)
    } catch (err) {
      return text(err instanceof Error ? err.message : String(err), 502)
    }
    return json({ ok: true })
  }
  if (req.method === 'GET' && url.pathname === '/api/commands') {
    const sessionId = url.searchParams.get('sessionId') ?? ''
    const cwd = url.searchParams.get('cwd') ?? ''
    const live = UUID.test(sessionId) ? runner.commands(sessionId) : undefined
    if (live) return json(await live)
    if (!cwd.startsWith('/') || !isDir(cwd)) return json({ error: 'No folder at this path.' }, 400)
    return json(await supportedCommands(cwd))
  }
  if (req.method === 'GET' && url.pathname === '/api/fs/complete') return json(await complete(url.searchParams.get('q') ?? ''))
  if (req.method === 'GET' && url.pathname === '/api/fs/list') {
    try {
      return json(await listDir(url.searchParams.get('path') ?? '~'))
    } catch {
      return json({ error: 'Folder not found.' }, 404)
    }
  }
  if (req.method === 'POST' && url.pathname === '/api/fs/choose') {
    const body = (await req.json().catch(() => null)) as { start?: unknown } | null
    try {
      const path = await chooseFolder(typeof body?.start === 'string' ? body.start : undefined)
      return json(path ? { path } : { cancelled: true })
    } catch (err) {
      return json({ error: err instanceof Error ? err.message : String(err) }, 500)
    }
  }
  if (req.method === 'POST' && url.pathname === '/api/fs/pin') {
    const body = (await req.json().catch(() => null)) as { path?: unknown; pinned?: unknown } | null
    if (typeof body?.path !== 'string' || typeof body.pinned !== 'boolean') return json({ error: 'Invalid body.' }, 400)
    await setPinned(body.path, body.pinned)
    return json({ ok: true })
  }

  return json({ error: 'Not found' }, 404)
}

const MCP_ACTIONS = ['reconnect', 'enable', 'disable', 'remove', 'remove-everywhere'] as const
const text = (body: string, status: number) => new Response(body, { status })

/**
 * The folder the MCP & Skills page is about: a picked project, or the home
 * folder for every project. A session running here lends its live query.
 */
function toolsContext(cwd: unknown, sessionId: unknown) {
  const project = typeof cwd === 'string' && cwd !== ''
  if (project && (!isAbsolute(cwd) || !isDir(cwd))) return undefined
  const live = typeof sessionId === 'string' && UUID.test(sessionId) ? runner.liveQuery(sessionId) : undefined
  return { cwd: project ? cwd : homedir(), project, live }
}

/** Claude's servers for the folder (or run) and Codex's, each failing on its own. */
async function mcpList(cwd: string, live?: ReturnType<typeof runner.liveQuery>) {
  const [claude, codex, places] = await Promise.allSettled([claudeMcp(cwd, live), codexMcp(), mcpPlaces()])
  const where = places.status === 'fulfilled' ? places.value : new Map()
  const reason = (r: PromiseSettledResult<unknown>) => (r.status === 'rejected' ? (r.reason instanceof Error ? r.reason.message : String(r.reason)) : undefined)
  return {
    cwd,
    // Every place a removable server is configured, so the page can offer to remove it everywhere.
    claude: claude.status === 'fulfilled' ? claude.value.map((s) => (s.plugin || s.scope === 'claudeai' ? s : { ...s, places: where.get(s.name) ?? [] })) : [],
    codex: codex.status === 'fulfilled' ? codex.value : [],
    errors: { claude: reason(claude), codex: reason(codex) },
  }
}

/** The Git tab: reads by query string, every change through one POST. Git's refusals come back as 400 with its words. */
async function gitRoute(req: Request, url: URL) {
  const q = (k: string) => url.searchParams.get(k)
  const repo = q('repo') ?? ''
  try {
    if (req.method === 'GET' && url.pathname === '/api/git/repos') {
      const cwd = q('cwd') ?? ''
      if (!isAbsolute(cwd) || !isDir(cwd)) return json({ error: 'No folder at this path.' }, 400)
      return json(await gitRepo.repos(cwd))
    }
    if (req.method === 'GET' && url.pathname === '/api/git/status') return json(await gitRepo.status(repo))
    if (req.method === 'GET' && url.pathname === '/api/git/branches') return json(await gitRepo.branches(repo))
    if (req.method === 'GET' && url.pathname === '/api/git/log') return json(await gitRepo.log(repo))
    if (req.method === 'GET' && url.pathname === '/api/git/diff') {
      return json(await gitRepo.diff(repo, { path: q('path'), old: q('old'), untracked: q('untracked') === '1', commit: q('commit') }))
    }
    if (req.method === 'GET' && url.pathname === '/api/git/runs') return json(await actionRuns(repo, q('branch')))
    if (req.method === 'GET' && url.pathname === '/api/git/run') return json(await actionRun(repo, q('id')))
    if (req.method === 'GET' && url.pathname === '/api/git/run/log') return json(await failedLog(repo, q('id')))
    if (req.method === 'POST' && url.pathname === '/api/git/run/action') {
      const body = (await req.json().catch(() => null)) as { repo?: unknown; id?: unknown; action?: unknown } | null
      if (typeof body?.repo !== 'string') return json({ error: 'Invalid request.' }, 400)
      await runAction(body.repo, body.id, body.action)
      return json({ ok: true })
    }
    if (req.method === 'GET' && url.pathname === '/api/git/pulls') return json(await pulls(repo, q('state'), q('page')))
    if (req.method === 'POST' && url.pathname === '/api/git/pulls') {
      const body = (await req.json().catch(() => null)) as Record<string, unknown> | null
      if (!body || typeof body.repo !== 'string') return json({ error: 'Invalid request.' }, 400)
      return json(await createPull(body.repo, body))
    }
    if (req.method === 'POST' && url.pathname === '/api/git/pulls/message') {
      const body = (await req.json().catch(() => null)) as { repo?: unknown; base?: unknown; head?: unknown; provider?: unknown } | null
      if (typeof body?.repo !== 'string' || !isProvider(body.provider)) return json({ error: 'Invalid request.' }, 400)
      return json(await prMessage(body.repo, body.base, body.head, body.provider))
    }
    if (req.method === 'POST' && url.pathname === '/api/git/message') {
      const body = (await req.json().catch(() => null)) as { repo?: unknown; paths?: unknown; provider?: unknown } | null
      if (typeof body?.repo !== 'string' || !isProvider(body.provider)) return json({ error: 'Invalid request.' }, 400)
      return json(await commitMessage(body.repo, body.paths, body.provider))
    }
    if (req.method === 'POST' && url.pathname === '/api/git/action') {
      const body = (await req.json().catch(() => null)) as Record<string, unknown> | null
      if (!body || typeof body.repo !== 'string') return json({ error: 'Invalid request.' }, 400)
      await gitRepo.action(body.repo, body)
      return json({ ok: true })
    }
  } catch (err) {
    return json({ error: err instanceof Error ? err.message : String(err) }, 400)
  }
  return json({ error: 'Not found' }, 404)
}

function isDir(path: string) {
  try {
    return statSync(path).isDirectory()
  } catch {
    return false
  }
}

async function serveStatic(req: Request, url: URL): Promise<Response> {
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

type ClientMessage = { provider?: Provider } & (
  | { type: 'subscribe' | 'unsubscribe' | 'interrupt'; sessionId: string }
  | { type: 'mode'; sessionId: string; permissionMode: PermissionMode; afterPlan?: boolean }
  | {
      type: 'send'
      sessionId: string
      text: string
      attachments?: unknown
      permissionMode?: PermissionMode
      model?: unknown
      effort?: unknown
      newSession?: { cwd: string; model?: string; effort?: Effort; permissionMode: PermissionMode }
    }
  | { type: 'decide'; sessionId: string; id: string; decision: 'allow' | 'always' | 'deny'; message?: string; answers?: Record<string, string[]> }
)

function reply(ws: ServerWebSocket<unknown>, event: ServerEvent) {
  ws.send(JSON.stringify(event))
}

async function onClientMessage(ws: ServerWebSocket<unknown>, raw: string) {
  let msg: ClientMessage
  try {
    msg = JSON.parse(raw)
  } catch {
    return
  }
  if (typeof msg?.sessionId !== 'string' || !UUID.test(msg.sessionId)) return
  const provider = msg.provider ?? 'claude'
  if (!isProvider(provider)) return
  const { sessionId } = msg
  const active = runners[provider]

  try {
    switch (msg.type) {
      case 'subscribe':
        ws.subscribe(topic(sessionId))
        for (const e of active.snapshot(sessionId)) reply(ws, e)
        {
          const turn = turns.get(sessionId)
          if (turn) reply(ws, { type: 'phase', sessionId, ...turn })
        }
        return
      case 'unsubscribe':
        ws.unsubscribe(topic(sessionId))
        return
      case 'interrupt':
        await active.interrupt(sessionId)
        return
      case 'decide':
        if (!['allow', 'always', 'deny'].includes(msg.decision) || typeof msg.id !== 'string' || !isAnswers(msg.answers)) return
        active.decide(sessionId, msg)
        return
      case 'mode':
        if (provider !== 'claude' || !MODES.includes(msg.permissionMode)) return
        await runner.setMode(sessionId, msg.permissionMode, { afterPlan: msg.afterPlan === true })
        return
      case 'send': {
        const attachments = validAttachments(msg.attachments, provider)
        if (!attachments) throw new Error('Attachments are too large or not an image or PDF.')
        if (typeof msg.text !== 'string' || msg.text.length > MAX_PROMPT || (!msg.text.trim() && !attachments.length)) return
        if (msg.permissionMode !== undefined && !MODES.includes(msg.permissionMode)) return
        // The composer's model and effort: a model name or alias, and an effort level or '' for the default.
        const model = msg.model
        const effort = msg.effort
        if (model !== undefined && (typeof model !== 'string' || !MODEL_NAME.test(model))) throw new Error('Invalid model.')
        if (effort !== undefined && effort !== '' && !(provider === 'codex' ? isCodexEffort(effort) : isClaudeEffort(effort))) throw new Error('Invalid effort.')
        const ns = msg.newSession
        if (
          ns &&
          (typeof ns.cwd !== 'string' ||
            !ns.cwd.startsWith('/') ||
            !isDir(ns.cwd) ||
            !MODES.includes(ns.permissionMode) ||
            (ns.model !== undefined && (typeof ns.model !== 'string' || ns.model.length > 100)) ||
            !isClaudeEffort(ns.effort))
        )
          throw new Error('Invalid new session options.')
        ws.subscribe(topic(sessionId))
        // A run from before a reload still holds this session: end it, so the new run is the only writer.
        if (provider === 'claude' && !runner.statuses()[sessionId]) {
          const stray = (await strays()).find((s) => s.sessionId === sessionId)
          if (stray) await endStray(stray.pid)
        }
        // Codex threads are created up front (POST /api/codex/threads), so only Claude takes newSession here.
        if (provider === 'codex') await codex.send(sessionId, msg.text, attachments, { model, effort: effort as string | undefined })
        else
          await runner.send(sessionId, msg.text, {
            attachments,
            permissionMode: msg.permissionMode,
            model,
            effort: effort as Effort | '' | undefined,
            newSession: ns,
          })
        return
      }
    }
  } catch (err) {
    reply(ws, { type: 'status', sessionId, status: 'error', error: err instanceof Error ? err.message : String(err) })
  }
}

/**
 * Ends idle runs this server lost track of in a reload, and returns the rest.
 * A busy one is left to finish its turn; it is ended once idle, or when its
 * session is sent to again.
 */
async function reapStrays() {
  const tracked = runner.statuses()
  const all = (await strays()).filter((s) => !tracked[s.sessionId])
  await Promise.all(all.filter((s) => !s.busy).map((s) => endStray(s.pid)))
  return all.filter((s) => s.busy)
}
void reapStrays()

const server = Bun.serve({
  hostname: '127.0.0.1',
  port: PORT,
  async fetch(req, srv) {
    const url = new URL(req.url)
    try {
      if (url.pathname === '/ws') {
        const denied = guard.check(req, { needsToken: true })
        if (denied) return denied
        return srv.upgrade(req) ? undefined : new Response('Upgrade failed', { status: 400 })
      }
      return url.pathname.startsWith('/api/') ? await api(req, url) : await serveStatic(req, url)
    } catch (err) {
      console.error(err)
      return json({ error: err instanceof Error ? err.message : 'Internal error' }, 500)
    }
  },
  websocket: {
    // Base64 images and PDFs ride in a send message (see MAX_ATTACHED).
    maxPayloadLength: 32 * MB,
    open(ws) {
      ws.subscribe('all')
    },
    message(ws, raw) {
      void onClientMessage(ws, String(raw))
    },
  },
})

console.log(`razh listening on http://${server.hostname}:${server.port}`)
