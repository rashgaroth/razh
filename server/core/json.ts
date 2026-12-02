import { readFile } from 'node:fs/promises'

/** A JSON object from disk, or `{}` when the file is missing or unreadable. */
export async function readJson(path: string): Promise<Record<string, unknown>> {
  try {
    return JSON.parse(await readFile(path, 'utf8'))
  } catch {
    return {}
  }
}
