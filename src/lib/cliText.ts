/**
 * The Claude CLI writes its own markup into user turns of the transcript:
 * slash commands, their output, `!` shell commands, background task notices,
 * and context it injects for the model. This turns that markup into something
 * the chat view can draw.
 */
export type CliText =
  | { kind: 'text'; text: string }
  | { kind: 'command'; name: string; args: string }
  | { kind: 'output'; text: string; error: boolean }
  | { kind: 'note'; text: string }

/** Context meant for the model only. */
const HIDDEN = /<(system-reminder|local-command-caveat|tools-used-before-summary|fork-boilerplate)>[\s\S]*?<\/\1>/g
// eslint-disable-next-line no-control-regex
const ANSI = /\x1b\[[0-9;]*[A-Za-z]/g

function tag(text: string, name: string) {
  return text.match(new RegExp(`<${name}>([\\s\\S]*?)</${name}>`))?.[1]?.trim()
}

/** Returns null when nothing in the text is meant for a human. */
export function cliText(raw: string): CliText | null {
  const text = raw.replace(HIDDEN, '').trim()
  if (!text) return null
  if (!text.startsWith('<')) return { kind: 'text', text }

  const name = tag(text, 'command-name')
  const message = tag(text, 'command-message')
  if (name || message) return { kind: 'command', name: name || `/${message}`, args: tag(text, 'command-args') ?? '' }

  const bash = tag(text, 'bash-input')
  if (bash !== undefined) return { kind: 'command', name: '!', args: bash }

  const stdout = tag(text, 'local-command-stdout') ?? tag(text, 'bash-stdout')
  const stderr = tag(text, 'local-command-stderr') ?? tag(text, 'bash-stderr')
  if (stdout !== undefined || stderr !== undefined) {
    const out = [stdout, stderr].filter(Boolean).join('\n').replace(ANSI, '').trim()
    return out ? { kind: 'output', text: out, error: !!stderr } : null
  }

  if (text.startsWith('<task-notification>')) {
    const summary = tag(text, 'summary')
    return summary ? { kind: 'note', text: summary } : null
  }

  return { kind: 'text', text }
}
