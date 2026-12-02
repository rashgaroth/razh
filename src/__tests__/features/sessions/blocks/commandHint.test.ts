import { expect, test } from 'bun:test'
import { commandHint } from '@/features/sessions/blocks/shell'

test('commandHint drops a leading cd and shortens home paths', () => {
  expect(commandHint('cd /Users/me/app/web/src && cat app/page.tsx; ls modules')).toBe('cat app/page.tsx; ls modules')
  expect(commandHint('cd "$S/wt-clip"; git push')).toBe('git push')
  expect(commandHint('node /Users/me/.claude/skills/x.mjs\nsecond line')).toBe('node ~/.claude/skills/x.mjs')
  expect(commandHint('cd /tmp')).toBe('cd /tmp')
})
