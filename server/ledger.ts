import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { APP_DIR } from './guard'

function readIds(file: string, pick: (v: unknown) => unknown) {
  try {
    const v = pick(JSON.parse(readFileSync(file, 'utf8')))
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : v && typeof v === 'object' ? Object.keys(v) : []
  } catch {
    return []
  }
}

/**
 * Sessions RAZH has driven at least once (started or resumed here), kept
 * across restarts. It feeds the RAZH filter. Transcripts cannot tell: RAZH and
 * other SDK agents both write `sdk-ts`, and a session resumed here keeps the
 * entrypoint it was born with. The first run seeds it from the per-session
 * modes file, which every Claude run here has written to.
 */
export function createLedger(
  file = join(APP_DIR, 'driven.json'),
  seeds = [join(APP_DIR, 'modes.json'), join(homedir(), '.nvp-assistant', 'modes.json')],
) {
  const seeded = !existsSync(file)
  const ids = new Set(seeded ? seeds.flatMap((s) => readIds(s, (v) => (v as { modes?: unknown })?.modes)) : readIds(file, (v) => v))
  const save = () => {
    try {
      writeFileSync(file, JSON.stringify([...ids]), { mode: 0o600 })
    } catch (err) {
      console.error('Could not save the RAZH session list:', err)
    }
  }
  if (seeded) save()
  return {
    add(id: string) {
      if (ids.has(id)) return
      ids.add(id)
      save()
    },
    has: (id: string) => ids.has(id),
  }
}
