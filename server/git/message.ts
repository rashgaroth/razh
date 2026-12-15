import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { query } from '../claude/query'
import { branchName, git, openRepo, remoteOf, selectedDiff } from './repo'

/**
 * Writes a commit message for the picked files, with Claude or Codex. Neither
 * gets tools or the user's settings: their diff and recent subjects are
 * the whole input, so nothing here can touch the repo.
 */

const MAX_PATCH = 60_000
const TIMEOUT_MS = 120_000

export type CommitMessage = { summary: string; description: string }

async function prompt(repo: string, paths: unknown) {
  const [stat, patch, recent] = await Promise.all([
    selectedDiff(repo, paths, ['--stat']),
    selectedDiff(repo, paths),
    git(['log', '-n', '15', '--format=%s'], repo, { ok: [0, 128] }),
  ])
  if (!patch.trim()) throw new Error('Pick some changed files first.')
  const cut = patch.length > MAX_PATCH ? `${patch.slice(0, MAX_PATCH)}\n[diff cut at ${MAX_PATCH} characters]` : patch
  return [
    'Write the git commit message for the changes below.',
    'Reply with JSON only: {"summary": string, "description": string}.',
    '- summary: imperative mood, at most 72 characters, no trailing period. Follow the conventions of the recent subjects (prefixes, casing) when they have any.',
    '- description: why the change was made and what it does, in short plain sentences or "- " bullets, wrapped at 72 columns. Empty string when the summary says it all.',
    'Professional English. No slang, no emoji, no persona, no markdown headings, nothing about who or what wrote it. Do not run commands or read files: everything you need is here.',
    '',
    'Recent subjects:',
    recent.trim() || '(none)',
    '',
    'Files:',
    stat.trim(),
    '',
    'Diff:',
    cut,
  ].join('\n')
}

/** The JSON object in a reply, tolerating code fences or a line of prose around it. */
export function parseMessage(text: string): CommitMessage {
  const json = text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1)
  try {
    const o = JSON.parse(json) as Partial<CommitMessage>
    if (typeof o.summary === 'string' && o.summary.trim()) {
      return { summary: o.summary.trim().split('\n')[0], description: typeof o.description === 'string' ? o.description.trim() : '' }
    }
  } catch {}
  const [summary = '', ...rest] = text.trim().split('\n')
  if (!summary.trim()) throw new Error('The model returned no message.')
  return { summary: summary.trim(), description: rest.join('\n').trim() }
}

async function withClaude(text: string) {
  const q = query({
    prompt: text,
    options: {
      model: 'haiku',
      tools: [],
      maxTurns: 1,
      settingSources: [],
      strictMcpConfig: true,
      settings: { disableClaudeAiConnectors: true },
      persistSession: false,
      cwd: tmpdir(),
    },
  })
  const timer = setTimeout(() => q.close(), TIMEOUT_MS)
  try {
    for await (const m of q) {
      if (m.type !== 'result') continue
      if (m.subtype !== 'success') throw new Error('Claude could not write a message.')
      return m.result
    }
    throw new Error('Claude stopped before answering.')
  } finally {
    clearTimeout(timer)
    q.close()
  }
}

const SCHEMA = {
  type: 'object',
  properties: { summary: { type: 'string' }, description: { type: 'string' } },
  required: ['summary', 'description'],
  additionalProperties: false,
}

async function withCodex(text: string) {
  const bin = Bun.which('codex')
  if (!bin) throw new Error('Codex is not installed.')
  // Runs outside the repo so no project AGENTS.md is read; read-only, nothing saved.
  const dir = await mkdtemp(join(tmpdir(), 'razh-commit-'))
  try {
    await writeFile(join(dir, 'schema.json'), JSON.stringify(SCHEMA))
    const out = join(dir, 'last.txt')
    const p = Bun.spawn(
      [bin, 'exec', '--ephemeral', '--skip-git-repo-check', '-s', 'read-only', '-c', 'model_reasoning_effort="low"', '--output-schema', join(dir, 'schema.json'), '-o', out, '-'],
      { cwd: dir, stdin: new Blob([text]), stdout: 'ignore', stderr: 'pipe', timeout: TIMEOUT_MS },
    )
    const [err, code] = await Promise.all([new Response(p.stderr).text(), p.exited])
    if (p.signalCode) throw new Error('Codex took too long.')
    if (code !== 0) throw new Error(err.trim().split('\n').pop() || `Codex exited with ${code}`)
    return await readFile(out, 'utf8')
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

export async function commitMessage(repo: string, paths: unknown, provider: 'claude' | 'codex') {
  const text = await prompt(repo, paths)
  return parseMessage(provider === 'codex' ? await withCodex(text) : await withClaude(text))
}

/** A pull request title and body for what `head` (HEAD when unset) adds on top of `base`, from its commits and diff. */
async function prPrompt(repo: string, rawBase: unknown, rawHead: unknown) {
  await openRepo(repo)
  const range = `${await remoteOf(repo)}/${await branchName(repo, rawBase)}`
  const tip = rawHead ? `refs/heads/${await branchName(repo, rawHead)}` : 'HEAD'
  const [commits, stat, patch] = await Promise.all([
    git(['log', '--format=- %s%n%b', `${range}..${tip}`], repo),
    git(['diff', '--no-color', '--no-ext-diff', '-M', '--stat', `${range}...${tip}`], repo),
    git(['diff', '--no-color', '--no-ext-diff', '-M', `${range}...${tip}`], repo),
  ])
  if (!patch.trim()) throw new Error(`This branch has no commits on top of ${range}.`)
  const cut = patch.length > MAX_PATCH ? `${patch.slice(0, MAX_PATCH)}\n[diff cut at ${MAX_PATCH} characters]` : patch
  return [
    'Write the GitHub pull request title and description for the branch below.',
    'Reply with JSON only: {"summary": string, "description": string}.',
    '- summary: the PR title, at most 72 characters, no trailing period. Follow the conventions of the commit subjects (prefixes, casing) when they have any.',
    '- description: GitHub markdown. A short paragraph on why, then "- " bullets on what changed. No headings, no testing checklist unless the commits mention tests.',
    'Professional English. No slang, no emoji, no persona, nothing about who or what wrote it. Do not run commands or read files: everything you need is here.',
    '',
    'Commits:',
    commits.trim() || '(none)',
    '',
    'Files:',
    stat.trim(),
    '',
    'Diff:',
    cut,
  ].join('\n')
}

export async function prMessage(repo: string, base: unknown, head: unknown, provider: 'claude' | 'codex') {
  const text = await prPrompt(repo, base, head)
  return parseMessage(provider === 'codex' ? await withCodex(text) : await withClaude(text))
}
