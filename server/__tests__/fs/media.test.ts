import { afterAll, expect, test } from 'bun:test'
import { existsSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileInfo, resolveMedia, serveFile, trashMedia } from '../../fs/media'

const dir = mkdtempSync(join(tmpdir(), 'razh-files-'))
afterAll(() => rmSync(dir, { recursive: true, force: true }))

writeFileSync(join(dir, 'clip.mp4'), new Uint8Array(1000))
writeFileSync(join(dir, 'secret.txt'), 'key')
writeFileSync(join(dir, 'logo.svg'), '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>')
symlinkSync(join(dir, 'secret.txt'), join(dir, 'looks-like.png'))

test('only media files are resolved, judged by the real path', async () => {
  expect(await resolveMedia(join(dir, 'clip.mp4'))).toMatchObject({ type: 'video/mp4', size: 1000 })
  expect(await resolveMedia(join(dir, 'secret.txt'))).toBeUndefined()
  // A .png name on a link to a text file is refused.
  expect(await resolveMedia(join(dir, 'looks-like.png'))).toBeUndefined()
  expect(await resolveMedia('relative/clip.mp4')).toBeUndefined()
  expect(await fileInfo(join(dir, 'missing.mp4'))).toEqual({ exists: false })
})

test('serves with nosniff, sandboxes SVG, and answers ranges', async () => {
  const svg = await serveFile(join(dir, 'logo.svg'), false)
  expect(svg.headers.get('content-security-policy')).toContain('sandbox')
  expect(svg.headers.get('x-content-type-options')).toBe('nosniff')
  expect((await serveFile(join(dir, 'secret.txt'), false)).status).toBe(404)

  const server = Bun.serve({ port: 0, fetch: () => serveFile(join(dir, 'clip.mp4'), true) })
  try {
    const res = await fetch(server.url, { headers: { range: 'bytes=10-19' } })
    expect(res.status).toBe(206)
    expect(res.headers.get('content-range')).toBe('bytes 10-19/1000')
    expect(res.headers.get('cache-control')).toContain('immutable')
  } finally {
    server.stop()
  }
})

test('trashMedia moves a media file to the Trash and refuses other files and links', async () => {
  const home = mkdtempSync(join(tmpdir(), 'razh-trash-'))
  const shot = join(home, 'shot.png')
  writeFileSync(shot, 'png')
  writeFileSync(join(home, 'notes.txt'), 'text')
  writeFileSync(join(home, 'real.png'), 'png')
  symlinkSync(join(home, 'real.png'), join(home, 'link.png'))

  expect(await trashMedia(shot, { home })).toBe(true)
  expect(existsSync(shot)).toBe(false)
  expect(existsSync(join(home, '.Trash', 'shot.png'))).toBe(true)

  expect(await trashMedia(join(home, 'notes.txt'), { home })).toBe(false)
  expect(existsSync(join(home, 'notes.txt'))).toBe(true)
  await expect(trashMedia(join(home, 'link.png'), { home })).rejects.toThrow('link')
  expect(existsSync(join(home, 'real.png'))).toBe(true)
  rmSync(home, { recursive: true, force: true })
})
