import { createSdkMcpServer, tool, type McpSdkServerConfigWithInstance } from '@anthropic-ai/claude-agent-sdk'
import { z } from 'zod'
import { nextFires } from './due'
import { SCHEDULE_MODES, scheduleError } from './input'
import type { Scheduler } from './scheduler'
import type { Schedule, ScheduleInput, ScheduleStore } from './store'

/**
 * `@Scheduler`: the in-process MCP server every Claude run started here gets,
 * so a chat can create, change and remove schedules. Runs the scheduler starts
 * do not get it (see `scheduled` in the runner).
 */

const TZ = Intl.DateTimeFormat().resolvedOptions().timeZone

const when = (ms: number) =>
  new Date(ms).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

const reply = (data: unknown) => ({ content: [{ type: 'text' as const, text: typeof data === 'string' ? data : JSON.stringify(data, null, 2) }] })
const failure = (message: string) => ({ content: [{ type: 'text' as const, text: message }], isError: true })

/** A schedule as Claude reads it: no run history, next fires in local time. */
const describe = (s: Schedule) => ({
  id: s.id,
  name: s.name,
  prompt: s.prompt,
  cron: s.cron,
  folder: s.cwd,
  permissionMode: s.permissionMode,
  model: s.model,
  enabled: s.enabled,
  nextRuns: s.enabled ? nextFires(s.cron, Date.now()).map(when) : [],
  lastRun: s.runs[0] && { status: s.runs[0].status, at: when(s.runs[0].firedAt), summary: s.runs[0].summary },
})

const INSTRUCTIONS = [
  'The user calls these tools "@Scheduler". Use them when the user writes @Scheduler or asks to schedule, change, pause, run or remove recurring Claude tasks.',
  'A schedule runs its prompt in a new Claude Code session in its folder each time its cron fires, while the RAZH app is running. The user reads each run on the Schedules page and can keep talking to it.',
  `Cron has five fields (minute hour day month weekday) in the Mac's local time zone, ${TZ}.`,
  // A schedule runs unattended, often with every tool allowed: a wrong guess repeats every day, so settle it first.
  'Never create a schedule from a first message alone. Treat a new schedule as a short conversation: work out what the user really wants before saving anything.',
  'Ask what is still open with the AskUserQuestion tool (the app shows its options as buttons), at most four questions at a time with concrete options, in the language the user writes in. Cover: what each run should do and what it should reply with or produce; when (time, days, how often); the folder only if the task needs a different one (the folder of this chat is the default, and the user picked it for this); and whether it may run tools without asking (Bypass, the default, since nobody watches) or should wait for approval. Skip what the user already settled, and ask a follow-up round when an answer opens a new question.',
  'Then restate the schedule in a few short lines (name, when in plain words, folder, permission mode, and the prompt it will run) and ask the user to confirm. Call create_schedule only after a clear yes; on any change, adjust and confirm again.',
  'Write the prompt for a future Claude that cannot see this conversation: self-contained, saying what to do and what to reply with. Keep the name short (2 to 5 words).',
  'Changing, pausing or removing an existing schedule needs only a one-line confirmation of what will change. After saving, tell the user in plain words when it runs next.',
].join(' ')

const modeSchema = z.enum(SCHEDULE_MODES as [string, ...string[]])

/** Builds the scheduler MCP server for one run, which knows the chat's session and folder. */
export function schedulerTools(store: ScheduleStore, scheduler: Scheduler, sessionId: string, cwd: string): McpSdkServerConfigWithInstance {
  const save = (patch: Partial<ScheduleInput>, apply: () => Schedule) => {
    const error = scheduleError(patch)
    if (error) return failure(error)
    const s = apply()
    return reply({ saved: describe(s) })
  }

  return createSdkMcpServer({
    name: 'scheduler',
    instructions: INSTRUCTIONS,
    alwaysLoad: true,
    tools: [
      tool('list_schedules', 'Lists every schedule with its next runs and last result.', {}, async () => reply(store.list().map(describe)), {
        annotations: { readOnlyHint: true },
      }),
      tool(
        'create_schedule',
        'Creates a schedule that runs a prompt in a new Claude session on a cron schedule. Call it only after the user confirmed your summary of the schedule.',
        {
          name: z.string().describe('Short name, 2 to 5 words.'),
          prompt: z.string().describe('Self-contained instruction for the future run.'),
          cron: z.string().describe('Five-field cron in local time, like "0 7 * * *".'),
          folder: z.string().optional().describe('Absolute folder the run starts in. Defaults to this chat\'s folder.'),
          permissionMode: modeSchema.optional().describe('Defaults to bypassPermissions, since nobody is there to approve tools.'),
          model: z.string().optional().describe('Model alias like "opus" or "sonnet". Defaults to the CLI default.'),
        },
        async (a) => {
          const input: ScheduleInput = {
            name: a.name.trim(),
            prompt: a.prompt.trim(),
            cron: a.cron.trim(),
            cwd: a.folder ?? cwd,
            model: a.model,
            permissionMode: (a.permissionMode ?? 'bypassPermissions') as ScheduleInput['permissionMode'],
            enabled: true,
            createdFrom: sessionId,
          }
          return save(input, () => store.create(input))
        },
      ),
      tool(
        'update_schedule',
        'Changes a schedule. Only the fields given change; set enabled to false to pause it.',
        {
          id: z.string(),
          name: z.string().optional(),
          prompt: z.string().optional(),
          cron: z.string().optional(),
          folder: z.string().optional(),
          permissionMode: modeSchema.optional(),
          model: z.string().optional(),
          enabled: z.boolean().optional(),
        },
        async ({ id, folder, ...rest }) => {
          if (!store.get(id)) return failure('No schedule with this id. Call list_schedules for the ids.')
          const patch = Object.fromEntries(Object.entries({ ...rest, cwd: folder }).filter(([, v]) => v !== undefined)) as Partial<ScheduleInput>
          return save(patch, () => store.update(id, patch))
        },
      ),
      tool('delete_schedule', 'Removes a schedule. Its past runs stay as sessions.', { id: z.string() }, async ({ id }) =>
        store.remove(id) ? reply('Removed.') : failure('No schedule with this id.'),
      ),
      tool('run_schedule_now', 'Runs a schedule once now, outside its schedule.', { id: z.string() }, async ({ id }) => {
        if (!store.get(id)) return failure('No schedule with this id.')
        const started = await scheduler.runNow(id)
        return reply(started ? `Started run ${started}.` : 'Skipped: its last run is still going.')
      }),
    ],
  })
}
