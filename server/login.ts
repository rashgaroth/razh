import type { Subprocess } from 'bun'

/**
 * Signs the user back in to Claude Code or Codex through their own CLI, so an
 * expired login is fixed without leaving the app. Both CLIs open the browser
 * themselves and wait for its callback on localhost; RAZH only starts the
 * command, keeps the sign-in URL it prints (for a browser that did not open)
 * and reports how it ended. No credential passes through RAZH.
 */

export type LoginProvider = 'claude' | 'codex'
export type LoginState = { state: 'idle' | 'pending' | 'done' | 'failed'; url?: string; message?: string }

const COMMAND: Record<LoginProvider, string[]> = { claude: ['auth', 'login'], codex: ['login'] }
const NAME: Record<LoginProvider, string> = { claude: 'Claude Code', codex: 'Codex' }
const TIMEOUT_MS = 10 * 60_000
// eslint-disable-next-line no-control-regex
const ESCAPES = /\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b\[[0-9;?]*[A-Za-z]/g
const URL_RE = /https:\/\/[^\s"'<>]+/

type Login = LoginState & { proc?: Subprocess }
const logins = new Map<LoginProvider, Login>()

const view = (l: Login | undefined): LoginState => (l ? { state: l.state, url: l.url, message: l.message } : { state: 'idle' })

export function loginState(provider: LoginProvider) {
  return view(logins.get(provider))
}

/** Starts a sign-in (or joins the one already running) and waits briefly for its URL. */
export async function startLogin(provider: LoginProvider, onDone: () => void): Promise<LoginState> {
  const current = logins.get(provider)
  if (current?.state === 'pending') return view(current)
  const bin = Bun.which(provider)
  if (!bin) return { state: 'failed', message: `${NAME[provider]} is not installed. Run \`${provider} ${COMMAND[provider].join(' ')}\` in a terminal.` }

  // stdin stays open: Claude's login also accepts a pasted code there and gives up when it closes.
  const proc = Bun.spawn([bin, ...COMMAND[provider]], {
    stdin: 'pipe',
    stdout: 'pipe',
    stderr: 'pipe',
    timeout: TIMEOUT_MS,
    env: { ...process.env, NO_COLOR: '1', FORCE_COLOR: '0' },
  })
  const login: Login = { state: 'pending', proc }
  logins.set(provider, login)

  let out = ''
  const read = async (stream: ReadableStream<Uint8Array>) => {
    const decoder = new TextDecoder()
    for await (const chunk of stream) {
      out += decoder.decode(chunk, { stream: true }).replace(ESCAPES, '')
      login.url ??= URL_RE.exec(out)?.[0]
    }
  }
  void Promise.all([read(proc.stdout), read(proc.stderr), proc.exited]).then(([, , code]) => {
    if (logins.get(provider) !== login) return
    login.proc = undefined
    if (code === 0) {
      login.state = 'done'
      onDone()
      return
    }
    login.state = 'failed'
    const last = out.trim().split('\n').filter(Boolean).pop()
    login.message = proc.signalCode
      ? 'Sign-in took too long and was stopped.'
      : `${last ? `${last} ` : ''}If it keeps failing, run \`${provider} ${COMMAND[provider].join(' ')}\` in a terminal.`
  })

  // The CLI prints its URL as it opens the browser; a moment is enough to catch it.
  for (let i = 0; i < 30 && !login.url && login.state === 'pending'; i++) await Bun.sleep(100)
  return view(login)
}

export function cancelLogin(provider: LoginProvider) {
  const login = logins.get(provider)
  logins.delete(provider)
  login?.proc?.kill()
}
