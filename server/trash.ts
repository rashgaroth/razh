import { existsSync } from 'node:fs'
import { mkdir, rename } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, join } from 'node:path'

/** A free name in the Trash, the way Finder numbers duplicates. */
function freeName(trash: string, name: string) {
  let p = join(trash, name)
  for (let i = 2; existsSync(p); i++) p = join(trash, `${name} ${i}`)
  return p
}

/**
 * Moves a file or folder to the Trash: gone from its folder, still
 * recoverable. Finder's Put Back is not offered, since Finder did not move it.
 */
export async function moveToTrash(path: string, { home = homedir() } = {}) {
  const trash = join(home, '.Trash')
  await mkdir(trash, { recursive: true })
  try {
    await rename(path, freeName(trash, basename(path)))
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'EXDEV') throw new Error('This file is on another disk; move it to the Trash in Finder.')
    throw err
  }
}
