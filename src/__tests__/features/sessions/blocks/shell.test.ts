import { expect, test } from 'bun:test'
import { tokenizeShell, type ShellKind } from '@/features/sessions/blocks/shell'

const kinds = (src: string) =>
  tokenizeShell(src).flatMap((t) =>
    t.kind === 'text' ? t.text.split(/\s+/).filter(Boolean).map((w) => ['text', w] as [ShellKind, string]) : [[t.kind, t.text] as [ShellKind, string]],
  )

test('tokenizeShell colors commands, flags, strings and operators', () => {
  expect(kinds(`sed -i '' "4s/a/b/" src/x.tsx && bun run lint 2>&1 | grep -c warning`)).toEqual([
    ['command', 'sed'],
    ['flag', '-i'],
    ['string', "''"],
    ['string', '"4s/a/b/"'],
    ['text', 'src/x.tsx'],
    ['operator', '&&'],
    ['command', 'bun'],
    ['text', 'run'],
    ['text', 'lint'],
    ['operator', '2>&1'],
    ['operator', '|'],
    ['command', 'grep'],
    ['flag', '-c'],
    ['text', 'warning'],
  ])
  expect(kinds('T=$(cat ~/t); sudo lsof -ti tcp:4317 # find it')).toEqual([
    ['variable', 'T='],
    ['operator', '$('],
    ['command', 'cat'],
    ['text', '~/t'],
    ['operator', ')'],
    ['operator', ';'],
    ['command', 'sudo'],
    ['command', 'lsof'],
    ['flag', '-ti'],
    ['text', 'tcp:4317'],
    ['comment', '# find it'],
  ])
})

test('tokenizeShell keeps heredoc bodies as one block', () => {
  const t = tokenizeShell("python3 - <<'EOF'\nprint('hi') && x\nEOF\necho done")
  expect(t.map((x) => x.kind).filter((k) => k !== 'text')).toEqual(['command', 'operator', 'heredoc', 'operator', 'command'])
  expect(t.find((x) => x.kind === 'heredoc')!.text).toBe("print('hi') && x\n")
})
