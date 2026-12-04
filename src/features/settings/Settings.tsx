import { useState, type ReactNode } from 'react'
import { Segmented } from '@/components/Segmented'
import { ModeSwitch } from '@/features/sessions/new/ModeSwitch'
import { ModelPicker } from '@/features/sessions/new/ModelPicker'
import { loadPrefs, parseModel, savePrefs, type NewSessionPrefs } from '@/features/sessions/new/prefs'
import { setTheme, useThemePref, type ThemePref } from '@/lib/theme'

const THEMES: { value: ThemePref; label: string }[] = [
  { value: 'system', label: 'System' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
]

function Row({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div className="grid gap-x-8 gap-y-2 border-t border-hairline py-5 sm:grid-cols-[14rem_1fr]">
      <div>
        <p className="text-xs font-medium">{label}</p>
        {hint && <p className="mt-0.5 text-2xs text-ink-3">{hint}</p>}
      </div>
      <div className="min-w-0">{children}</div>
    </div>
  )
}

function Path({ path, what }: { path: string; what: string }) {
  return (
    <p className="flex flex-wrap items-baseline gap-x-3 py-0.5 text-xs">
      <code className="font-mono text-ink">{path}</code>
      <span className="text-2xs text-ink-3">{what}</span>
    </p>
  )
}

export function Settings() {
  const theme = useThemePref()
  const [prefs, setPrefs] = useState(loadPrefs)

  function update(next: Partial<NewSessionPrefs>) {
    const merged = { ...prefs, ...next }
    setPrefs(merged)
    savePrefs(merged)
  }

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-3xl px-8 pt-10 pb-12">
        <header className="space-y-1 pb-6">
          <h1 className="text-lg font-semibold">Settings</h1>
          <p className="text-xs text-ink-3">Saved in this browser. Nothing here touches your Claude Code configuration.</p>
        </header>

        <Row label="Theme" hint="System follows macOS appearance.">
          <Segmented label="Theme" value={theme} options={THEMES} onChange={setTheme} />
        </Row>

        <Row label="New session defaults" hint="Preselected on the New session page. Changing them there updates these too.">
          <div className="flex flex-wrap items-start gap-3">
            <ModelPicker value={prefs.model} onChange={(model) => update({ model })} />
            <ModeSwitch value={prefs.mode} onChange={(mode) => update({ mode })} provider={parseModel(prefs.model).provider} />
          </div>
        </Row>

        <Row label="Data on this Mac" hint="Read by this app; sessions themselves stay where Claude Code keeps them.">
          <Path path="~/.claude/projects" what="Claude Code transcripts (read, and appended to when you send)" />
          <Path path="~/.codex/sessions" what="Codex transcripts (read through codex app-server and for usage)" />
          <Path path="~/.razh/usage.db" what="Usage index, rebuilt from transcripts at any time" />
          <Path path="~/.razh/pinned.json" what="Pinned folders" />
          <Path path="~/.razh/schedules.json" what="Schedules and their recent runs" />
          <Path path="~/.razh/folder-tags.json" what="Color tags on project folders" />
          <Path path="~/.razh/driven.json" what="Sessions RAZH has run, for the RAZH filter" />
          <Path path="~/.razh/token" what="Local access token. Keep it private." />
        </Row>

        <Row label="Away from the Mac" hint="This app only listens on 127.0.0.1.">
          <p className="max-w-[60ch] text-xs leading-relaxed text-ink-2">
            Use Claude Code Remote Control: run <code className="rounded-sm bg-paper-2 px-1 font-mono">/remote-control</code> in a
            session, then continue it from the Claude app on your iPhone. The Mac must stay awake.
          </p>
        </Row>
      </div>
    </div>
  )
}
