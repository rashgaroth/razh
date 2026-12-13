import type { AgentStore } from '../agents/store'
import type { InboxStore } from '../inbox/store'
import type { WorkspaceStore } from './store'

/**
 * Deleting a workspace and everything it holds: its runs stop, every session
 * that ran in its folder (agent chats, task runs, and chats a `/clear` moved)
 * goes to the Trash, then its agents, tasks, notes, inbox and folder go. The
 * WhatsApp link serves every workspace, so it is unlinked only once no other
 * workspace listens to a group. The project folders and the agents' branches
 * in them are not touched.
 */
export async function removeWorkspace(
  id: string,
  deps: {
    workspaces: WorkspaceStore
    agents: AgentStore
    inbox: InboxStore
    /** Stops the workspace's runs and chats and settles its tasks. */
    dropWorkspace: (id: string) => void
    /** Claude sessions whose folder is `dir` or inside it. */
    sessionsIn: (dir: string) => Promise<string[]>
    stop: (sessionId: string) => void
    /** Moves a session's transcript to the Trash. */
    deleteSession: (sessionId: string) => Promise<unknown>
    whatsapp: { status: () => { state: string }; logout: () => Promise<void> }
  },
): Promise<{ removed: boolean; sessions: number; unlinked: boolean }> {
  const { workspaces, agents, inbox, whatsapp } = deps
  if (!workspaces.get(id)) return { removed: false, sessions: 0, unlinked: false }
  const ids = new Set([...agents.sessions({ workspaceId: id }), ...(await deps.sessionsIn(workspaces.dir(id)))])
  deps.dropWorkspace(id)
  let sessions = 0
  for (const sessionId of ids) {
    deps.stop(sessionId)
    // A session that never wrote a transcript (a start that failed) has nothing to delete.
    if (
      await deps.deleteSession(sessionId).then(
        () => true,
        () => false,
      )
    )
      sessions++
  }
  inbox.purge(id)
  const removed = workspaces.remove(id)
  const unlinked = whatsapp.status().state !== 'off' && !workspaces.list().some((w) => w.groups.length > 0)
  if (unlinked) await whatsapp.logout()
  return { removed, sessions, unlinked }
}
