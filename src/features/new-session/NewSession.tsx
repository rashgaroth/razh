import { useQuery, useQueryClient } from '@tanstack/react-query'
import { AnimatePresence, motion } from 'motion/react'
import { useDeferredValue, useEffect, useRef, useState } from 'react'
import IconSend from '~icons/solar/arrow-up-bold-duotone'
import IconBranch from '~icons/solar/branching-paths-down-bold-duotone'
import IconColumns from '~icons/solar/folder-path-connect-bold-duotone'
import IconPin from '~icons/solar/pin-bold-duotone'
import { api } from '@/lib/api'
import { tilde, timeAgo } from '@/lib/format'
import { cn } from '@/lib/utils'
import { FolderColumns } from './FolderColumns'
import { ModeSwitch } from './ModeSwitch'
import { EffortPicker, ModelPicker } from './ModelPicker'
import { useModelInfo } from './models'
import { PathField, type DirEntry } from './PathField'
import { addPending } from './pending'
import { loadPrefs, parseModel, savePrefs, type Mode } from './prefs'

type Place = { path: string; name: string; last?: number; count: number }
type Places = { home: string; pinned: Place[]; recent: Place[] }
type Listing = { path: string; parent: string | null; git: boolean; entries: DirEntry[] }

const ease = [0.23, 1, 0.32, 1] as const
function PlaceRow({ place, home, pinned, onPick, onPin }: { place: Place; home: string; pinned: boolean; onPick: () => void; onPin: () => void }) {
  return (
    <li className="group relative">
      <button
        type="button"
        onClick={onPick}
        className="pressable flex w-full items-center gap-2.5 rounded-md px-2.5 py-1.5 text-left hover:bg-paper-2"
      >
        <span className="min-w-0 flex-1">
          <span className="block truncate text-xs font-medium">{place.name}</span>
          <span className="block truncate font-mono text-2xs text-ink-3">{tilde(place.path, home)}</span>
        </span>
        <span className="shrink-0 text-right text-2xs text-ink-3 tabular">
          {place.count > 0 && `${place.count} sessions`}
          {place.last ? <span className="block">{timeAgo(place.last)}</span> : null}
        </span>
      </button>
      <button
        type="button"
        onClick={onPin}
        aria-label={pinned ? `Unpin ${place.name}` : `Pin ${place.name}`}
        aria-pressed={pinned}
        className={cn(
          'pressable absolute top-1/2 right-24 grid size-6 -translate-y-1/2 place-items-center rounded-md transition-opacity duration-150 hover:bg-paper-3',
          pinned ? 'text-ink opacity-100' : 'text-ink-3 opacity-0 group-hover:opacity-100 focus-visible:opacity-100',
        )}
      >
        <IconPin className="size-3.5" />
      </button>
    </li>
  )
}

export function NewSession({ onStart }: { onStart: (sessionId: string) => void }) {
  const queryClient = useQueryClient()
  const [prefs] = useState(loadPrefs)
  const [path, setPath] = useState('')
  const [browse, setBrowse] = useState(false)
  const [model, setModel] = useState(prefs.model)
  const [mode, setMode] = useState<Mode>(prefs.mode)
  const [effortPref, setEffort] = useState(prefs.effort)
  const [prompt, setPrompt] = useState('')
  const [starting, setStarting] = useState(false)
  const [startError, setStartError] = useState<string>()
  const { provider, model: modelId } = parseModel(model)
  // A saved effort the picked model does not offer falls back to the model's default.
  const effort = useModelInfo(model)?.supportedEffortLevels?.includes(effortPref) ? effortPref : undefined
  const pathRef = useRef<HTMLInputElement>(null)
  const promptRef = useRef<HTMLTextAreaElement>(null)

  const places = useQuery({ queryKey: ['places'], queryFn: () => api<Places>('/api/fs/places') })
  const home = places.data?.home ?? ''

  // Validate the typed folder; this also resolves `~` to the absolute path we start in.
  const target = useDeferredValue(path.trim().replace(/(.)\/+$/, '$1'))
  const folder = useQuery({
    queryKey: ['fs-list', target],
    queryFn: () => api<Listing>(`/api/fs/list?path=${encodeURIComponent(target)}`),
    enabled: target.length > 0,
    retry: false,
  })
  const cwd = target && folder.isSuccess ? folder.data.path : undefined
  const isGit = !!cwd && folder.data?.git
  const canStart = !!cwd && prompt.trim().length > 0 && !starting

  useEffect(() => {
    pathRef.current?.focus({ preventScroll: true })
  }, [])

  async function togglePin(p: Place, pinned: boolean) {
    await api('/api/fs/pin', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ path: p.path, pinned: !pinned }),
    })
    void queryClient.invalidateQueries({ queryKey: ['places'] })
  }

  function pick(abs: string) {
    setPath(`${tilde(abs, home)}`)
    promptRef.current?.focus({ preventScroll: true })
  }

  async function start() {
    if (!canStart || !cwd) return
    savePrefs({ model, mode, effort: effortPref })
    setStartError(undefined)
    let sessionId: string = crypto.randomUUID()
    if (provider === 'codex') {
      // Codex assigns thread ids, so the thread is created before the chat opens.
      setStarting(true)
      try {
        const res = await api<{ sessionId: string }>('/api/codex/threads', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ cwd, model: modelId, effort, permissionMode: mode }),
        })
        sessionId = res.sessionId
      } catch (err) {
        setStartError(err instanceof Error ? err.message.replace(/^\d+ /, '') : 'Could not start Codex.')
        setStarting(false)
        return
      }
    }
    addPending({ sessionId, provider, cwd, model: modelId, effort, permissionMode: mode, prompt: prompt.trim(), createdAt: Date.now() })
    onStart(sessionId)
  }

  const showPlaces = !browse && places.data && (places.data.pinned.length > 0 || places.data.recent.length > 0)

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto flex max-w-2xl flex-col gap-6 px-6 pt-16 pb-10">
        <header className="space-y-1">
          <h1 className="text-lg font-semibold">New session</h1>
          <p className="text-xs text-ink-3">Pick a folder, choose how Claude may work, then say what you need.</p>
        </header>

        <section className="space-y-2">
          <div className="flex items-start gap-2">
            <div className="flex-1">
              <PathField ref={pathRef} value={path} home={home} onChange={setPath} onConfirm={() => promptRef.current?.focus({ preventScroll: true })} />
            </div>
            <button
              type="button"
              onClick={() => setBrowse((v) => !v)}
              aria-pressed={browse}
              aria-label="Browse folders"
              className={cn(
                'squircle pressable grid size-11 shrink-0 place-items-center rounded-lg transition-colors duration-150',
                browse ? 'bg-ink text-paper' : 'bg-paper-2 text-ink-3 hover:text-ink',
              )}
            >
              <IconColumns className="size-5" />
            </button>
          </div>

          <div className="flex h-4 min-w-0 items-center gap-1.5 px-1 text-2xs">
            <AnimatePresence mode="popLayout" initial={false}>
              {target && (
                <motion.span
                  key={cwd ? 'ok' : folder.isError ? 'bad' : 'wait'}
                  initial={{ opacity: 0, filter: 'blur(2px)' }}
                  animate={{ opacity: 1, filter: 'blur(0px)' }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.15, ease }}
                  className={cn('flex min-w-0 items-center gap-1.5', cwd ? 'text-ink-3' : folder.isError ? 'text-error' : 'text-ink-3')}
                >
                  {cwd ? (
                    <>
                      <span className="truncate font-mono">{tilde(cwd, home)}</span>
                      {isGit && (
                        <span className="inline-flex items-center gap-0.5">
                          <IconBranch className="size-3" /> git
                        </span>
                      )}
                    </>
                  ) : folder.isError ? (
                    'No folder at this path.'
                  ) : (
                    'Checking…'
                  )}
                </motion.span>
              )}
            </AnimatePresence>
          </div>

          <AnimatePresence initial={false} mode="popLayout">
            {browse && home && (
              <motion.div
                key="columns"
                initial={{ opacity: 0, transform: 'translateY(-6px)' }}
                animate={{ opacity: 1, transform: 'translateY(0px)' }}
                exit={{ opacity: 0, transition: { duration: 0.12 } }}
                transition={{ duration: 0.22, ease }}
              >
                <FolderColumns path={cwd ?? home} home={home} onPick={(p) => setPath(tilde(p, home))} />
              </motion.div>
            )}
            {showPlaces && (
              <motion.div
                key="places"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0, transition: { duration: 0.1 } }}
                transition={{ duration: 0.2, ease }}
                className="grid gap-x-6 gap-y-4 sm:grid-cols-2"
              >
                {places.data!.pinned.length > 0 && (
                  <div>
                    <h2 className="px-2.5 pb-1 text-2xs font-medium tracking-wide text-ink-3 uppercase">Pinned</h2>
                    <ul>
                      {places.data!.pinned.map((p) => (
                        <PlaceRow key={p.path} place={p} home={home} pinned onPick={() => pick(p.path)} onPin={() => togglePin(p, true)} />
                      ))}
                    </ul>
                  </div>
                )}
                <div className={cn(places.data!.pinned.length === 0 && 'sm:col-span-2')}>
                  <h2 className="px-2.5 pb-1 text-2xs font-medium tracking-wide text-ink-3 uppercase">Recent</h2>
                  <ul className={cn(places.data!.pinned.length === 0 && 'sm:grid sm:grid-cols-2 sm:gap-x-6')}>
                    {places.data!.recent.map((p) => (
                      <PlaceRow key={p.path} place={p} home={home} pinned={false} onPick={() => pick(p.path)} onPin={() => togglePin(p, false)} />
                    ))}
                  </ul>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </section>

        <section className="flex flex-wrap items-start gap-3">
          <ModelPicker value={model} onChange={setModel} />
          <EffortPicker model={model} value={effortPref} onChange={setEffort} />
          <ModeSwitch value={mode} onChange={setMode} provider={provider} />
        </section>

        <motion.div
          layoutId="composer-box"
          transition={{ duration: 0.3, ease }}
          className="squircle flex items-end gap-2 rounded-lg bg-paper-2 p-1.5 pl-3 focus-within:ring-1 focus-within:ring-ink-3/40"
        >
          <textarea
            ref={promptRef}
            value={prompt}
            rows={2}
            onChange={(e) => setPrompt(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault()
                void start()
              }
            }}
            placeholder={cwd ? `What should Claude do in ${cwd.split('/').pop()}?` : 'Pick a folder first'}
            aria-label="First message"
            className="max-h-72 min-h-12 flex-1 resize-none bg-transparent py-1 text-sm leading-5 outline-none [field-sizing:content] placeholder:text-ink-3"
          />
          <button
            type="button"
            onClick={start}
            disabled={!canStart}
            aria-label={starting ? 'Starting session' : 'Start session'}
            aria-busy={starting}
            className="squircle pressable grid size-8 shrink-0 place-items-center rounded-md bg-ink text-paper transition-opacity duration-150 disabled:opacity-30"
          >
            {starting ? (
              <motion.span
                className="size-3.5 rounded-full border-2 border-paper/30 border-t-paper"
                animate={{ rotate: 360 }}
                transition={{ duration: 0.7, repeat: Infinity, ease: 'linear' }}
              />
            ) : (
              <IconSend className="size-4" />
            )}
          </button>
        </motion.div>
        <AnimatePresence>
          {startError && (
            <motion.p
              role="alert"
              initial={{ opacity: 0, transform: 'translateY(-4px)' }}
              animate={{ opacity: 1, transform: 'translateY(0px)' }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.18, ease }}
              className="-mt-3 text-xs text-error"
            >
              {startError}
            </motion.p>
          )}
        </AnimatePresence>
      </div>
    </div>
  )
}
