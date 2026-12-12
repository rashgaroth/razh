import { createSdkMcpServer, tool, type McpSdkServerConfigWithInstance } from '@anthropic-ai/claude-agent-sdk'
import { z } from 'zod'
import type { Todo, TodoStore } from './store'

/**
 * `@Todos`: the in-process MCP server every Claude run started here gets, so
 * Claude can pin what the user still has to do onto the chat's to-do note
 * instead of leaving it at the end of a long reply.
 */

const reply = (data: unknown) => ({ content: [{ type: 'text' as const, text: typeof data === 'string' ? data : JSON.stringify(data, null, 2) }] })
const failure = (message: string) => ({ content: [{ type: 'text' as const, text: message }], isError: true })

const describe = (t: Todo) => ({ id: t.id, text: t.text, done: t.done })

const INSTRUCTIONS = [
  'The user calls these tools "@Todos". RAZH shows a to-do note beside this chat with the things the user has to do themselves. The user often skims the end of a long reply, so a step left only in prose gets missed; the note is what they check.',
  'When you finish a piece of work and something is left that only the user can do (test or check the result, open a page or screen, restart or deploy something, find or supply an image, file, key or decision, run a command you cannot run), call add_todos, and still say it in your reply.',
  'One item per thing to do, not per step: checking one feature is one item, not a test plan. Usually one to four items; keep each under about 12 words, as an imperative line in the language the user writes in, naming the page, file, URL or command so it can be acted on without rereading the chat. Detailed steps belong in your reply.',
  'Do not add work you will do yourself, optional ideas, or things the user already did. When the user says an item is done, or you confirm it yourself, call complete_todo with its id (list_todos gives the ids).',
].join(' ')

/** Builds the to-do MCP server for one run, which writes to that chat's note. */
export function todoTools(store: TodoStore, session: () => string): McpSdkServerConfigWithInstance {
  return createSdkMcpServer({
    name: 'todos',
    instructions: INSTRUCTIONS,
    alwaysLoad: true,
    tools: [
      tool(
        'add_todos',
        'Adds things the user has to do themselves to the to-do note beside this chat. Repeats of an open item are skipped.',
        { items: z.array(z.string()).min(1).max(10).describe('One short imperative line per action.') },
        async ({ items }) => {
          const added = store.add(session(), items)
          return added.length ? reply({ added: added.map(describe) }) : failure('Nothing added: every item was blank or already on the note.')
        },
      ),
      tool('list_todos', "Lists the items on this chat's to-do note, open and done.", {}, async () => reply(store.list(session()).map(describe)), {
        annotations: { readOnlyHint: true },
      }),
      tool('complete_todo', 'Ticks an item off the note once the user did it or you confirmed it.', { id: z.string() }, async ({ id }) =>
        store.setDone(session(), id, true) ? reply('Ticked off.') : failure('No item with this id. Call list_todos for the ids.'),
      ),
    ],
  })
}
