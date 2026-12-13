import { expect, test } from 'bun:test'
import { existsSync, readFileSync } from 'node:fs'
import { avatarFile, isEmoji, MAX_AVATAR_BYTES, removeAvatar, saveAvatar } from '../../agents/avatar'
import { fixture } from '../workspace/fixture'

test('an avatar emoji is one pictographic grapheme', () => {
  for (const ok of ['🦊', '👩‍💻', '🇮🇩', '❤️', '👍🏽']) expect(isEmoji(ok)).toBe(true)
  for (const bad of ['', 'A', 'ab', '🦊🦊', '1', ':)', 42, null, '<script>']) expect(isEmoji(bad)).toBe(false)
})

test('an uploaded picture replaces the old one, keeps a new version, and goes with removal', () => {
  const { workspaces, ws, agents } = fixture()
  const dir = workspaces.dir(ws.id)
  const agent = agents.create(ws.id, { name: 'Dev', role: '', prompt: '', tools: ['Read'], folders: [], dailyTokens: 10_000, enabled: true })
  expect(agent.avatar).toBe('')

  const png = saveAvatar(dir, agent.id, 'image/png', new Uint8Array([1, 2]), 1)
  expect(png).toBe('image:png:1')
  const webp = saveAvatar(dir, agent.id, 'image/webp', new Uint8Array([3]), 2)
  expect(existsSync(avatarFile(dir, agent.id, png)!)).toBe(false)
  expect([...readFileSync(avatarFile(dir, agent.id, webp)!)]).toEqual([3])
  expect(agents.setAvatar(agent.id, webp).avatar).toBe('image:webp:2')

  expect(avatarFile(dir, agent.id, '🦊')).toBeUndefined()
  expect(() => saveAvatar(dir, agent.id, 'image/svg+xml', new Uint8Array([1]))).toThrow('PNG, JPEG or WebP')
  expect(() => saveAvatar(dir, agent.id, 'image/png', new Uint8Array(MAX_AVATAR_BYTES + 1))).toThrow('over 512 KB')

  removeAvatar(dir, agent.id)
  expect(existsSync(avatarFile(dir, agent.id, webp)!)).toBe(false)
})
