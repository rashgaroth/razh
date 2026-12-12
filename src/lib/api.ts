let ready: Promise<void> | null = null

/** Gets the local token cookie once; every API call waits on it. */
export function bootstrap() {
  ready ??= fetch('/api/session', { credentials: 'same-origin' }).then(() => undefined)
  return ready
}

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  await bootstrap()
  const res = await fetch(path, { credentials: 'same-origin', ...init })
  if (!res.ok) throw new Error(`${res.status} ${await res.text()}`)
  return res.json() as Promise<T>
}

/** The message of a failed `api()` call: the server's `{ error }` text without the status code. */
export function apiError(err: Error | null | undefined) {
  if (!err) return undefined
  const raw = err.message.replace(/^\d{3}\s+/, '')
  try {
    return (JSON.parse(raw) as { error?: string }).error ?? raw
  } catch {
    return raw
  }
}
