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
