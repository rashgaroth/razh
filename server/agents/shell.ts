import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { judgeGh, judgeGit } from './gitCommand'
import { parseLine, type Simple, type Word } from './parse'
import { absolute, argValue, ask, carriesData, checkPath, namesPath, scratch, type Reach, type Verdict } from './reach'

/**
 * The judgement on a Bash command an agent wants to run. The line is parsed
 * into simple commands, and each must be one an agent runs on its own: a
 * command that only reads, git, gh, curl and the package tools in the forms
 * listed here, file changes inside the agent's own folders. Anything else
 * asks Dwi. The shell keeps its folder between commands, so a change counts
 * as inside the agent's folders only when the line itself says where it
 * happens (`cd <folder> && …`, `git -C <folder> …`, or absolute paths).
 *
 * ponytail: a judgement of the text, not isolation. A script in a folder the
 * agent may change can do anything once a package script runs it; Claude
 * Code's sandbox (`sandbox.filesystem`) is the upgrade once its network rules
 * are worked out for git and gh.
 */

/** Commands that need Dwi whatever their folder, each with the reason the approval card shows. */
const GATED: [RegExp, string][] = [
  [/\bgit\b[^;&|\n]*\bmerge\b/, 'Merging needs your approval.'],
  [/\bgh\s+pr\s+merge\b/, 'Merging a pull request needs your approval.'],
  [/\bgit\b[^;&|\n]*\bpush\b[^;&|\n]*(?:--force\b|--force-with-lease\b|\s-f\b|\s\+)/, 'Force-pushing needs your approval.'],
  [/\bgit\b[^;&|\n]*\bpush\b[^;&|\n]*--(?:tags|mirror|all|delete)\b/, 'This push needs your approval.'],
  [/\bdeploy\b/i, 'Deploying needs your approval.'],
  [/\bvercel\b[^;&|\n]*--prod\b/, 'Deploying needs your approval.'],
  [/\b(?:npm|bun|pnpm|yarn)\s+publish\b/, 'Publishing a package needs your approval.'],
  [/\bgh\s+(?:release|workflow\s+run)\b/, 'Releases and workflow runs need your approval.'],
  [
    /\bgh\s+api\b[^;&|\n]*(?:(?:-X|--method)\s*(?:POST|PUT|PATCH|DELETE)\b|\s-[fF]\s|--(?:field|raw-field|input)\b)/i,
    'Changing GitHub through its API needs your approval.',
  ],
  [
    /\bcurl\b[^;&|\n]*(?:(?:-X|--request)\s*(?:POST|PUT|PATCH|DELETE)\b|\s-(?:d|F|T)\b|--(?:data[\w-]*|form|upload-file|json)\b)/i,
    'Sending data out needs your approval.',
  ],
]

/** Commands that only read (their paths are still checked). */
const READERS = new Set(
  'ls cat head tail grep egrep fgrep rg wc sort uniq cut tr diff cmp comm echo printf pwd which type stat du df jq basename dirname realpath readlink date true false test [ sleep tree column nl od sha1sum sha256sum shasum md5 md5sum seq whoami uname id'.split(
    ' ',
  ),
)

/** Reader options that write a file or run a command. */
const READER_RISKS: Record<string, RegExp> = { sort: /^(?:-\w*o|--output|--compress-program)/, tree: /^-\w*o/, rg: /^--pre\b/, printf: /^-v/ }

/** Commands that change every file they name. */
const CHANGERS = new Set('mkdir touch rm rmdir mv cp ln chmod tee unzip'.split(' '))

/** Tools run from a package (`npx tsc`) or directly that check code; `--write`/`--fix` make them change files. */
const CHECKERS = new Set('tsc eslint prettier oxlint biome vitest jest knip'.split(' '))

/** Package-manager subcommands that change the project's dependencies; naming a package to add runs registry code, so that asks. */
const INSTALLS = new Set('install i add ci remove rm uninstall update upgrade link'.split(' '))
const REMOVES = new Set(['remove', 'rm', 'uninstall'])

/** Package-manager subcommands that run the project's own scripts and tests, or only read. Anything else (create, init, publish, -e) asks. */
const PM_RUNS = new Set('run run-script test t build outdated ls list why info view'.split(' '))

/** Package-manager options that run code given on the command line or loaded first. */
const PM_CODE = /^(?:-e|--eval|-p|--print|-r|--require|--preload)(?:=|$)/

/** Script names that release or deploy. */
const SHIPS = /deploy|release|publish|prod/i

/** Request headers curl may send on its own: content negotiation, never credentials or free text. */
const CURL_HEADERS = /^(?:accept|accept-language|content-type|cache-control):\s*[\w*/.,;=+ -]{0,64}$/i

/** Variables that change which program runs or what it loads: setting one can run any code. */
const SENSITIVE_VAR =
  /^(?:PATH|IFS|CDPATH|FPATH|BASH_ENV|ENV|ZDOTDIR|HOME|SHELL|PROMPT_COMMAND|PS4|EDITOR|VISUAL|PAGER|BROWSER|NODE_OPTIONS|NODE_PATH|(?:GIT|GH|LD|DYLD|NPM_CONFIG|BUN|PYTHON|PERL5?|RUBY|SSH|CURL)\w*|\w*_PROXY)$/i

/** sed commands that write a file or run one (`w file`, `s/a/b/w file`, `e`, `r file`). */
const SED_RISKS = /(?:^|[;{}\n\d$/])\s*[wWrRe](?:\s|$)|\/[gpiI\d]*[we](?:\s|;|$)/

/** curl switches that take no value, and options whose value follows. */
const CURL_SWITCHES =
  /^(?:-[sSLIifvkO]+|--(?:silent|show-error|location|head|include|fail|fail-with-body|verbose|insecure|compressed|remote-name|create-dirs|globoff|no-progress-meter))$/
const CURL_VALUED = /^(?:-[sSLIifvk]*[mHowX]|--(?:max-time|connect-timeout|retry|header|output|write-out|request))$/

/** Options naming where a build or check writes its output. */
const OUT_FLAG = /^--out(?:put)?(?:-?(?:dir|file))?$/i

const allow: Verdict = { behavior: 'allow' }

/** What earlier commands on the line set up: the shell's folder and the variables assigned. */
type State = { cwd: string | undefined; vars: Map<string, string | undefined> }
type Context = State & { reach: Reach }

const copy = (s: State): State => ({ cwd: s.cwd, vars: new Map(s.vars) })

/** Makes whatever changed since `before` unknown: the command may not have run. */
function forget(ctx: State, before: State) {
  if (ctx.cwd !== before.cwd) ctx.cwd = undefined
  for (const [k, v] of ctx.vars) if (before.vars.get(k) !== v) ctx.vars.set(k, undefined)
}

/** A word's text with the variables set earlier on the line filled in; undefined when it depends on something unknown. */
function valueOf(w: Word, vars: Context['vars']) {
  if (!w.dynamic) return w.text
  if (w.output) return undefined
  let unknown = false
  const text = w.text.replace(/\$(?:\{(\w+)\}|(\w+))/g, (_, a: string | undefined, b: string | undefined) => {
    const name = (a ?? b)!
    if (name === 'HOME') return homedir()
    const v = vars.get(name)
    if (v === undefined) unknown = true
    return v ?? ''
  })
  // An unquoted value with spaces splits into several words, so its text is not one path.
  return unknown || text.includes('$') || (w.split && /\s/.test(text)) ? undefined : text
}

/** The verdict on one simple command, which may move the shell's folder in `ctx`. */
function judgeSimple(c: Simple, ctx: Context): Verdict {
  const words: string[] = []
  const known: boolean[] = []
  for (const w of c.words) {
    const v = valueOf(w, ctx.vars)
    words.push(v ?? w.text)
    known.push(v !== undefined)
  }
  // Leading NAME=value words set variables: for the rest of the line, or with a command after them, for that command only.
  const set: [string, string | undefined][] = []
  while (words.length && /^[A-Za-z_]\w*=/.test(words[0]!)) {
    const [name, ...rest] = words.shift()!.split('=')
    if (SENSITIVE_VAR.test(name!)) return ask(`Setting ${name} changes which program runs or what it loads, which needs your approval.`)
    set.push([name!, known.shift() ? rest.join('=') : undefined])
  }
  for (const [name, value] of set) ctx.vars.set(name, words.length ? undefined : value)
  const { reach, cwd } = ctx
  for (const w of c.writes) {
    const v = valueOf(w, ctx.vars)
    const verdict = v === undefined ? ask('This command writes to a file it does not name.') : checkPath(v, reach, cwd, true)
    if (verdict) return verdict
  }
  for (const w of c.reads) {
    const v = valueOf(w, ctx.vars)
    const verdict = v === undefined ? ask('This command reads a file it does not name.') : checkPath(v, reach, cwd, false)
    if (verdict) return verdict
  }
  if (!words.length) return allow
  const [name, ...args] = words as [string, ...string[]]
  if (!known[0]) return ask('This command runs a command it builds at run time, which cannot be checked first.')
  if (name === 'sudo') return { behavior: 'deny', message: 'Agents do not run sudo.' }
  // A value only known when it runs could be any path; output text and git/gh messages are the exceptions.
  const message = (prev: string | undefined, a: string) =>
    (name === 'git' || name === 'gh') && (/^(?:-m|--message|-t|--title|-b|--body|--notes)$/.test(prev ?? '') || /^--(?:message|title|body|notes)=/.test(a))
  if (name !== 'echo' && name !== 'printf' && args.some((a, i) => !known[i + 1] && !message(args[i - 1], a)))
    return ask('This command uses a value that is only known when it runs.')

  // Every argument that names a path is checked, and with `change` every plain one is a file changed.
  const paths = (from: string[], change: boolean) => {
    for (let i = 0; i < from.length; i++) {
      const a = from[i]!
      const flag = a.startsWith('-')
      if (flag && OUT_FLAG.test(a.split('=')[0]!)) {
        const verdict = checkPath(a.includes('=') ? argValue(a) : (from[++i] ?? ''), reach, cwd, true)
        if (verdict) return verdict
        continue
      }
      // `@file` reads a file into an argument (curl -H @file).
      const value = argValue(a).replace(/^@/, '')
      if (!value || /^[a-z][\w+.-]*:\/\//i.test(value)) continue
      if (!namesPath(value) && !(change && !flag)) continue
      const verdict = checkPath(value, reach, cwd, change && !flag)
      if (verdict) return verdict
    }
    return undefined
  }
  const read = () => paths(args, false) ?? allow
  // The folder the command works in must be one the agent may change.
  const here = () => checkPath('.', reach, cwd, true) ?? read()

  if (name === 'cd' || name === 'pushd') {
    const to = args.find((a) => !a.startsWith('-'))
    if (!to) return ask('This command changes to a folder it does not name.')
    const verdict = checkPath(to, reach, cwd, false)
    if (verdict) return verdict
    ctx.cwd = absolute(to, cwd)
    return ctx.cwd === undefined ? ask(`This command changes to a folder it does not name (${to}).`) : allow
  }
  if (READERS.has(name)) {
    if (args.some((a) => READER_RISKS[name]?.test(a))) return ask(`${name} writes a file or runs a command here.`)
    if (name === 'uniq' && args.filter((a) => !a.startsWith('-')).length > 1) return ask('uniq writes its output to a file here.')
    return read()
  }
  if (name === 'sed') {
    if (args.some((a) => SED_RISKS.test(a) || /^-f$|^--file/.test(a))) return ask('This sed script writes a file or runs a command.')
    if (!args.some((a) => /^(?:-i|--in-place)/.test(a) || /^-[a-hj-z]*i/.test(a))) return read()
    // The script is the first plain word unless -e gave it; the rest are the files changed in place.
    const plain = args.filter((a) => a && !a.startsWith('-'))
    return paths(args.includes('-e') || args.includes('--expression') ? plain : plain.slice(1), true) ?? read()
  }
  if (name === 'awk' || name === 'gawk')
    return args.some((a) => /system|getline|[|>]/.test(a) || /^-f$|^-i/.test(a)) ? ask('This awk program runs commands or writes files.') : read()
  if (name === 'find') {
    if (args.some((a) => /^-(?:exec|execdir|ok|okdir|fprint\w*|fls)$/.test(a))) return ask('find runs a command or writes a file here.')
    if (!args.includes('-delete')) return read()
    const first = args.findIndex((a) => a.startsWith('-'))
    const starts = args.slice(0, first < 0 ? args.length : first)
    return paths(starts.length ? starts : ['.'], true) ?? read()
  }
  if (CHANGERS.has(name))
    return (
      paths(
        args.filter((a) => a && !a.startsWith('-')),
        true,
      ) ?? read()
    )
  if (name === 'tar') return judgeTar(args, ctx, read)
  if (name === 'curl') return judgeCurl(args, ctx)
  if (name === 'git') return judgeGit(args, reach, cwd)
  if (name === 'gh') return judgeGh(args, reach, cwd)

  // Package tools run code from the folder they work in: never from a scratch folder, where anything may have been written.
  const runner = name === 'npx' || name === 'bunx' || name === 'pnpx' || CHECKERS.has(name) || ['bun', 'npm', 'pnpm', 'yarn'].includes(name)
  if (!runner) return ask(`${name} is not a command agents run on their own.`)
  const fromScratch = (p: string) => {
    const abs = absolute(p, cwd)
    return abs !== undefined && scratch(abs, reach)
  }
  if ((cwd && fromScratch('.')) || args.some((a) => namesPath(argValue(a)) && fromScratch(argValue(a))))
    return ask('Running code from a scratch folder needs your approval.')
  const checker = (rest: string[]) => (rest.some((a) => a === '--write' || a === '-w' || a === '--fix') ? here() : read())
  if (CHECKERS.has(name)) return checker(args)
  if (name === 'npx' || name === 'bunx' || name === 'pnpx') {
    const tool = args.find((a) => !a.startsWith('-'))
    return tool && CHECKERS.has(tool) ? checker(args) : ask(`Running ${tool ?? 'a package'} from the registry needs your approval.`)
  }
  const at = args.findIndex((a) => !a.startsWith('-'))
  const sub = args[at]
  const [target] = args.slice(at + 1).filter((a) => !a.startsWith('-'))
  if (!sub) return args.every((a) => a === '--version' || a === '-v') ? allow : ask(`${name} with these options needs your approval.`)
  if (args.slice(0, at).some((a) => !['--bun', '--silent', '-s', '--quiet', '-q'].includes(a)) || args.some((a) => PM_CODE.test(a)))
    return ask(`${name} with these options needs your approval.`)
  if (args.some((a) => /^(?:-g|--global|--prefix|--cwd|--dir|-C|--filter|-w|--workspace)(?:=|$)/.test(a)))
    return ask(`${name} working outside this folder needs your approval.`)
  if (INSTALLS.has(sub)) return target && !REMOVES.has(sub) ? ask(`Adding ${target} needs your approval.`) : here()
  if (sub === 'x' || sub === 'exec' || sub === 'dlx') {
    return target && CHECKERS.has(target) ? checker(args) : ask(`Running ${target ?? 'a package'} from the registry needs your approval.`)
  }
  if (!PM_RUNS.has(sub)) return ask(`${name} ${sub} needs your approval.`)
  if ((sub === 'run' || sub === 'run-script') && target && SHIPS.test(target)) return ask(`The ${target} script needs your approval.`)
  // A file run directly is code the judgement cannot see; a package script (bun test, npm run build) is the project's own.
  if (target && /^(?:run|run-script)$/.test(sub) && /[/.]/.test(target)) return ask('Running a file needs your approval.')
  return read()
}

/** tar lists on its own, and extracts or creates only where the agent may change files. */
function judgeTar(args: string[], ctx: Context, read: () => Verdict): Verdict {
  if (args.some((a) => /^--(?:to-command|use-compress-program|checkpoint-action|info-script|new-volume-script|rsh-command)|^-\w*[IFP]/.test(a)))
    return ask('This tar option runs a command or writes outside the folder.')
  const mode = (args[0] ?? '').replace(/^-/, '')
  if (mode.includes('t')) return read()
  const at = (re: RegExp) => {
    const i = args.findIndex((a) => re.test(a))
    return i < 0 ? undefined : args[i]!.includes('=') ? argValue(args[i]!) : args[i + 1]
  }
  const target = mode.includes('x') ? (at(/^(?:-C|--directory)(?:=|$)/) ?? '.') : mode.endsWith('f') ? args[1] : at(/^-\w*f$|^--file(?:=|$)/)
  return checkPath(target ?? '', ctx.reach, ctx.cwd, true) ?? read()
}

/** curl fetches http(s) addresses on its own, with a short list of options; saving the response is a change. */
function judgeCurl(args: string[], ctx: Context): Verdict {
  let remoteName = false
  for (let i = 0; i < args.length; i++) {
    const a = args[i]!
    if (!a.startsWith('-')) {
      if (!/^https?:\/\//i.test(a)) return ask('curl reaches only http and https addresses on its own.')
      if (carriesData(a)) return ask('Sending a request with data in its address needs your approval.')
      continue
    }
    const [flag, inline] = a.startsWith('--') && a.includes('=') ? [a.slice(0, a.indexOf('=')), argValue(a)] : [a, undefined]
    if (CURL_SWITCHES.test(flag)) {
      remoteName ||= flag === '--remote-name' || (!flag.startsWith('--') && flag.includes('O'))
      continue
    }
    if (!CURL_VALUED.test(flag)) return ask(`curl ${flag} needs your approval.`)
    const value = inline ?? args[++i] ?? ''
    if ((flag === '--request' || /^-\w*X$/.test(flag)) && !/^(?:GET|HEAD)$/i.test(value)) return ask('Sending data out needs your approval.')
    if ((flag === '--header' || /^-\w*H$/.test(flag)) && !CURL_HEADERS.test(value)) return ask('Sending a header that could carry data needs your approval.')
    const output = flag === '--output' || (!flag.startsWith('--') && flag.endsWith('o'))
    const verdict = output
      ? checkPath(value, ctx.reach, ctx.cwd, true)
      : value.startsWith('@')
        ? checkPath(value.slice(1), ctx.reach, ctx.cwd, false)
        : undefined
    if (verdict) return verdict
  }
  return remoteName ? (checkPath('.', ctx.reach, ctx.cwd, true) ?? allow) : allow
}

/** The verdict on a Bash command line for an agent with `reach`. */
export function judgeCommand(raw: string, reach: Reach): Verdict {
  // Quoted text (commit messages, echo) is not a command; "Fix deploy script" must not need approval.
  const bare = raw.replace(/'[^']*'|"(?:\\.|[^"\\])*"/g, "''")
  for (const [re, reason] of GATED) if (re.test(bare)) return ask(reason)
  const line = parseLine(raw)
  if (!line) return ask('This command uses shell syntax that cannot be checked first.')
  // Each command substitution is a command of its own; its output going to another host is data going out.
  for (const inner of line.substitutions) {
    const v = judgeCommand(inner, reach)
    if (v.behavior !== 'allow') return v
  }
  if (line.substitutions.length && line.commands.some((c) => c.words[0]?.text === 'curl'))
    return ask('Sending command output to another host needs your approval.')
  // What a cd or an assignment did holds only where it surely ran. `sure` is the state every later command sees whatever
  // failed; `ctx` adds what holds along the current `&&` chain. A subshell, a pipeline part or a background job keeps
  // its own state, and a command after `||` may or may not have run.
  const ctx: Context = { reach, cwd: undefined, vars: new Map() }
  let sure: State = { cwd: undefined, vars: new Map() }
  const groups: { ctx: State; sure: State }[] = []
  const piped = (s: string | undefined) => s === '|' || s === '&'
  for (let i = 0; i < line.commands.length; i++) {
    const c = line.commands[i]!
    while (groups.length < c.depth) {
      groups.push({ ctx: copy(ctx), sure })
      sure = copy(ctx)
    }
    while (groups.length > c.depth) {
      const g = groups.pop()!
      Object.assign(ctx, copy(g.ctx))
      sure = g.sure
    }
    if (c.sep !== '&&') Object.assign(ctx, copy(sure))
    const before = copy(ctx)
    const v = judgeSimple(c, ctx)
    if (v.behavior !== 'allow') return v
    if (piped(c.sep) || piped(line.commands[i + 1]?.sep)) Object.assign(ctx, before)
    else if (c.sep === '||') forget(ctx, before)
    else if (c.sep !== '&&') {
      sure = copy(ctx)
      // A cd to a folder that is not there fails, and what follows a `;` then runs where the shell already was.
      if (sure.cwd !== before.cwd && !(sure.cwd && existsSync(sure.cwd))) sure.cwd = undefined
    }
  }
  return allow
}
