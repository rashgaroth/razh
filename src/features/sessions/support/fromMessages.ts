import type { Block, HistoryMessage } from '@/lib/types'

/**
 * What the support panel reads from a session's messages: the latest thinking
 * and the files the agent touched. (Shells and artifacts come from the server,
 * which reads the whole transcript.)
 */
type ToolUse = Extract<Block, { type: 'tool_use' }>
type ToolResult = Extract<Block, { type: 'tool_result' }>

const toolUses = (messages: HistoryMessage[]) =>
  messages.flatMap((m) => m.content.filter((b): b is ToolUse => b.type === 'tool_use'))

export type Thinking = { thoughts: string[]; model?: string; latest: boolean }

/**
 * The thinking of the most recent assistant turn that has any. `latest` is
 * false when the user has prompted since (it belongs to an earlier turn).
 */
export function latestThinking(messages: HistoryMessage[]): Thinking | undefined {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i]
    if (m.type !== 'assistant') continue
    const thoughts = m.content.flatMap((b) => (b.type === 'thinking' && b.thinking.trim() ? [b.thinking] : []))
    if (!thoughts.length) continue
    // A turn's thinking can span several messages; gather the run back to the last user prompt.
    for (let j = i - 1; j >= 0 && !isPrompt(messages[j]); j--) {
      for (const b of [...messages[j].content].reverse()) if (b.type === 'thinking' && b.thinking.trim()) thoughts.unshift(b.thinking)
    }
    return { thoughts, model: m.model, latest: !messages.slice(i + 1).some(isPrompt) }
  }
  return undefined
}

const isPrompt = (m: HistoryMessage) => m.type === 'user' && m.content.some((b) => b.type === 'text' && b.text.trim())

export type FileTouch = { path: string; calls: ToolUse[]; failed: number }

const EDITS = new Set(['Edit', 'MultiEdit', 'Write'])

/** Files changed in the session, most recently touched first, with the calls that changed them. */
export function fileTouches(messages: HistoryMessage[], results: Map<string, ToolResult>): FileTouch[] {
  const byPath = new Map<string, FileTouch>()
  const touch = (path: string, call: ToolUse) => {
    const entry = byPath.get(path) ?? { path, calls: [], failed: 0 }
    byPath.delete(path)
    entry.calls.push(call)
    if (results.get(call.id)?.is_error) entry.failed++
    byPath.set(path, entry)
  }
  for (const b of toolUses(messages)) {
    if (EDITS.has(b.name) && typeof b.input.file_path === 'string') touch(b.input.file_path, b)
    else if (Array.isArray(b.input.changes)) {
      // Codex: one call can change several files; each file keeps only its own change.
      for (const c of b.input.changes as { path?: unknown }[]) {
        if (typeof c.path === 'string') touch(c.path, { ...b, input: { ...b.input, changes: [c] } })
      }
    }
  }
  return [...byPath.values()].reverse()
}

export type PlanState = 'draft' | 'review' | 'approved' | 'revising'
export type Plan = { text: string; state: PlanState; path?: string }

const PLAN_FILE = /\/\.claude\/plans\/[^/]+\.md$/

/**
 * Claude's current plan: what it last sent for review (ExitPlanMode), or the
 * plan file it is still writing in plan mode (`~/.claude/plans/*.md`, rebuilt
 * from its Write and Edit calls). The newest of the two wins. The review's
 * result says whether it was approved or sent back.
 */
export function latestPlan(messages: HistoryMessage[], results: Map<string, ToolResult>): Plan | undefined {
  let plan: Plan | undefined
  for (const b of toolUses(messages)) {
    const path = typeof b.input.file_path === 'string' ? b.input.file_path : ''
    if (b.name === 'ExitPlanMode' && typeof b.input.plan === 'string' && b.input.plan.trim()) {
      const r = results.get(b.id)
      const state: PlanState = !r ? 'review' : r.is_error ? 'revising' : 'approved'
      plan = { text: b.input.plan, state, path: typeof b.input.planFilePath === 'string' ? b.input.planFilePath : plan?.path }
    } else if (PLAN_FILE.test(path) && b.name === 'Write' && typeof b.input.content === 'string') {
      plan = { text: b.input.content, state: 'draft', path }
    } else if (PLAN_FILE.test(path) && b.name === 'Edit' && plan?.path === path && typeof b.input.old_string === 'string') {
      // ponytail: replays Edits on the last known text; an edit to a plan written before this transcript is skipped.
      const next = String(b.input.new_string ?? '')
      const text = b.input.replace_all ? plan.text.split(b.input.old_string).join(next) : plan.text.replace(b.input.old_string, () => next)
      plan = { text, state: 'draft', path }
    }
  }
  return plan
}

export type LoadedSkill = { name: string; by: 'agent' | 'you'; times: number }

/**
 * Skills loaded into the session so far, in the order they first came in:
 * ones the agent called with its Skill tool, and slash commands the user
 * typed (`isSkill` decides which typed commands are skills, not built-ins).
 * A skill's text stays in the conversation once loaded, so these need no
 * second call. Only the transcript the CLI still holds is read: after a
 * compaction, skills from before it no longer list.
 */
export function loadedSkills(messages: HistoryMessage[], isSkill: (name: string) => boolean): LoadedSkill[] {
  const found = new Map<string, LoadedSkill>()
  const add = (name: string, by: LoadedSkill['by']) => {
    const hit = found.get(name)
    if (hit) hit.times++
    else found.set(name, { name, by, times: 1 })
  }
  for (const m of messages) {
    for (const b of m.content) {
      if (b.type === 'tool_use' && b.name === 'Skill' && typeof b.input.skill === 'string') add(b.input.skill.replace(/^\//, ''), 'agent')
      if (m.type === 'user' && b.type === 'text') {
        const name = /<command-name>\/?([^<\s]+)<\/command-name>/.exec(b.text)?.[1]
        if (name && isSkill(name)) add(name, 'you')
      }
    }
  }
  return [...found.values()]
}
