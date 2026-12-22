import { homedir } from 'node:os'
import { isAbsolute } from 'node:path'
import { runner } from '../../app'
import { signingIn, startLogin } from '../../tools/login'
import { claudeAction, claudeMcp, closeAllProbes, codexMcp, mcpPlaces, removeMcp, removeMcpEverywhere, type McpAction } from '../../tools/mcp'
import { BusyError, reloadTools } from '../../tools/reload'
import { removeSkill, revealSkill, scanSkills, skillFile, uninstallPlugin } from '../../tools/skills'
import { body, errorMessage, json, text, type Route } from '../respond'
import { isDir, UUID } from '../validate'

const MCP_ACTIONS = ['reconnect', 'enable', 'disable', 'remove', 'remove-everywhere', 'login'] as const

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
  const reason = (r: PromiseSettledResult<unknown>) => (r.status === 'rejected' ? errorMessage(r.reason) : undefined)
  return {
    cwd,
    // Every place a removable server is configured, so the page can offer to remove it everywhere.
    claude: claude.status === 'fulfilled' ? claude.value.map((s) => (s.plugin || s.scope === 'claudeai' ? s : { ...s, places: where.get(s.name) ?? [] })) : [],
    codex: codex.status === 'fulfilled' ? codex.value : [],
    errors: { claude: reason(claude), codex: reason(codex) },
    // Sign-ins still waiting on the browser, so the page shows them and keeps looking.
    signingIn: signingIn(),
  }
}

/** The MCP & Skills page: servers and what can be done to them, skills, and plugins. */
export const toolRoutes: Route = async (req, url) => {
  const { method } = req
  const { pathname, searchParams } = url

  if (method === 'GET' && pathname === '/api/mcp') {
    const ctx = toolsContext(searchParams.get('cwd'), searchParams.get('sessionId'))
    if (!ctx) return json({ error: 'No folder at this path.' }, 400)
    return json(await mcpList(ctx.cwd, ctx.live))
  }

  if (method === 'POST' && pathname === '/api/mcp/action') {
    const b = await body(req)
    const ctx = toolsContext(b?.cwd, b?.sessionId)
    const { provider, name, action } = b ?? {}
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
        if (action === 'login') {
          if (entry.status !== 'needs-auth') return text('This server does not need a sign-in.', 400)
          const live = ctx.live
          await startLogin(name, ctx.cwd, () => {
            closeAllProbes()
            live?.reconnectMcpServer(name).catch(() => {})
          })
        } else if (action === 'remove') await removeMcp('claude', name, entry.scope, ctx.cwd)
        else if (action === 'remove-everywhere') {
          if (entry.plugin || entry.scope === 'claudeai') return text('This server is not removable here.', 400)
          await removeMcpEverywhere(name)
        } else if (action !== 'reconnect' && !ctx.project) return text('Pick a project to disable a server there.', 400)
        else await claudeAction(ctx.cwd, name, action as McpAction, ctx.live)
      }
    } catch (err) {
      return text(errorMessage(err), 502)
    }
    return json(await mcpList(ctx.cwd, ctx.live))
  }

  if (method === 'POST' && pathname === '/api/tools/reload') {
    const b = await body(req)
    const ctx = toolsContext(b?.cwd, b?.sessionId)
    if (!ctx?.project) return text('Invalid request.', 400)
    const id = b?.sessionId as string
    const run = ctx.live && {
      q: ctx.live,
      busy: ['running', 'waiting'].includes(runner.statuses()[id]),
      remote: !!runner.flags()[id]?.remote,
      stop: () => runner.stop(id),
    }
    try {
      return json({ reloaded: await reloadTools(ctx.cwd, run) })
    } catch (err) {
      return text(errorMessage(err), err instanceof BusyError ? 409 : 502)
    }
  }

  if (method === 'GET' && pathname === '/api/skills') {
    const ctx = toolsContext(searchParams.get('cwd'), null)
    if (!ctx) return json({ error: 'No folder at this path.' }, 400)
    return json(await scanSkills({ cwd: ctx.project ? ctx.cwd : undefined }))
  }
  if (method === 'GET' && pathname === '/api/skills/file') {
    const content = await skillFile(searchParams.get('path') ?? '')
    return content === undefined ? json({ error: 'Not a listed skill.' }, 404) : json({ text: content })
  }
  if (method === 'POST' && pathname === '/api/skills/reveal') {
    const path = (await body<{ path?: unknown }>(req))?.path
    return typeof path === 'string' && revealSkill(path) ? json({ ok: true }) : json({ error: 'Not a listed skill.' }, 404)
  }
  if (method === 'POST' && pathname === '/api/skills/remove') {
    const path = (await body<{ path?: unknown }>(req))?.path
    if (typeof path !== 'string') return text('Invalid request.', 400)
    try {
      await removeSkill(path)
    } catch (err) {
      return text(errorMessage(err), 400)
    }
    return json({ ok: true })
  }

  if (method === 'POST' && pathname === '/api/plugins/uninstall') {
    const b = await body(req)
    const ctx = toolsContext(b?.cwd, null)
    if (!ctx || typeof b?.name !== 'string') return text('Invalid request.', 400)
    try {
      await uninstallPlugin(b.name, ctx.cwd)
    } catch (err) {
      return text(errorMessage(err), 502)
    }
    return json({ ok: true })
  }

  return undefined
}
