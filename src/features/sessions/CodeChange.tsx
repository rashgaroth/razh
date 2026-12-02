import { FileDiff } from '@pierre/diffs/react'
import { useState, type CSSProperties, type ReactNode } from 'react'
import IconFile from '~icons/solar/file-text-bold-duotone'
import { cn } from '@/lib/utils'
import { codeChanges, type CodeChange } from '@/lib/codeChange'
import { shortPath } from '@/lib/format'
import { useResolvedTheme } from '@/lib/theme'

type DiffStyle = 'unified' | 'split'
const STYLE_KEY = 'razh:diff-style'
const STYLES = [
  { value: 'unified' as const, label: 'Unified' },
  { value: 'split' as const, label: 'Split' },
]

/** Options objects must stay stable across renders, so each combination is built once. */
const optionCache = new Map<string, object>()
function diffOptions(themeType: 'light' | 'dark', diffStyle: DiffStyle, snippet: boolean) {
  const key = `${themeType}:${diffStyle}:${snippet}`
  let o = optionCache.get(key)
  if (!o) {
    o = {
      theme: { light: 'vitesse-light', dark: 'vitesse-dark' },
      themeType,
      diffStyle,
      diffIndicators: 'classic',
      lineDiffType: 'word-alt',
      overflow: 'wrap',
      disableFileHeader: true,
      hunkSeparators: 'line-info',
      disableLineNumbers: snippet,
    }
    optionCache.set(key, o)
  }
  return o
}

/** Paper surfaces and the app's mono face inside the diff; red and green stay the library's GitHub-like fills. */
const surface = {
  '--diffs-light-bg': 'var(--paper)',
  '--diffs-dark-bg': 'var(--paper)',
  '--diffs-font-family': 'var(--font-mono)',
  '--diffs-header-font-family': 'var(--font-sans)',
  '--diffs-font-size': '11.5px',
  '--diffs-line-height': '1.65',
} as CSSProperties

/**
 * Unified / Split switch. The pill slides with a CSS transform rather than a
 * shared layout animation: this sits in a virtualized list whose rows move,
 * which throws off measured layout animations.
 */
function LayoutToggle({ value, onChange }: { value: DiffStyle; onChange: (v: DiffStyle) => void }) {
  return (
    <div role="radiogroup" aria-label="Diff layout" className="squircle relative grid h-6 shrink-0 grid-cols-2 rounded-md bg-paper-3/70 p-0.5 text-2xs">
      <span
        aria-hidden
        className={cn(
          'squircle absolute inset-y-0.5 left-0.5 w-[calc(50%-2px)] rounded-[5px] bg-ink transition-transform duration-200 ease-[cubic-bezier(0.23,1,0.32,1)]',
          value === 'split' && 'translate-x-full',
        )}
      />
      {STYLES.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          onClick={() => onChange(o.value)}
          className={cn(
            'pressable relative px-2 font-medium transition-colors duration-150',
            o.value === value ? 'text-paper' : 'text-ink-3 hover:text-ink',
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

type ToolCall = { name: string; input: Record<string, unknown> }

/** "+N −M" for a tool call; empty when the payload is not a readable edit. */
export function ChangeStats({ name, input }: ToolCall) {
  const changes = codeChanges(name, input)
  return <DiffStats added={changes.reduce((n, c) => n + c.added, 0)} removed={changes.reduce((n, c) => n + c.removed, 0)} />
}

function DiffStats({ added, removed }: { added: number; removed: number }) {
  return (
    <span className="shrink-0 font-mono text-2xs tabular">
      {added > 0 && <span className="text-diff-add">+{added}</span>}
      {added > 0 && removed > 0 && ' '}
      {removed > 0 && <span className="text-diff-del">−{removed}</span>}
    </span>
  )
}

/** Changed files from one tool call, drawn like a pull request diff. */
export function CodeChangeView({ name, input, error, fallback }: ToolCall & { error?: string; fallback: ReactNode }) {
  const changes = codeChanges(name, input)
  if (changes.length === 0) return fallback
  return <CodeChangesView changes={changes} error={error} />
}

/** Parsed file diffs, drawn like a pull request. Paths show as given. */
export function CodeChangesView({ changes, error }: { changes: CodeChange[]; error?: string }) {
  const themeType = useResolvedTheme()
  const [style, setStyle] = useState<DiffStyle>(() => (localStorage.getItem(STYLE_KEY) === 'split' ? 'split' : 'unified'))
  // Split only helps when both sides exist.
  const canSplit = changes.some((c) => c.added > 0 && c.removed > 0)

  return (
    <div className="space-y-2">
      {changes.map((c, i) => (
        <section key={i} className="squircle overflow-hidden rounded-lg border border-hairline bg-paper">
          <header className="flex items-center gap-2 border-b border-hairline bg-paper-2/60 py-1.5 pr-1.5 pl-3">
            <IconFile className="size-3.5 shrink-0 text-ink-3" />
            <span className="min-w-0 flex-1 truncate font-mono text-2xs text-ink-2">{shortPath(c.path)}</span>
            <DiffStats added={c.added} removed={c.removed} />
            {canSplit && i === 0 && (
              <LayoutToggle
                value={style}
                onChange={(v) => {
                  setStyle(v)
                  localStorage.setItem(STYLE_KEY, v)
                }}
              />
            )}
          </header>
          <div className="max-h-[28rem] overflow-auto">
            <FileDiff fileDiff={c.diff} options={diffOptions(themeType, canSplit ? style : 'unified', c.snippet)} style={surface} />
          </div>
        </section>
      ))}
      {error && <p className="px-1 text-2xs text-error">{error}</p>}
    </div>
  )
}
