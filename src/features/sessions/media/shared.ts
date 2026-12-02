import { useQuery } from '@tanstack/react-query'
import { createContext } from 'react'
import { api } from '@/lib/api'
import type { Output } from '@/lib/outputs'

export const ease = [0.23, 1, 0.32, 1] as const

export const iconButton =
  'pressable grid size-7 shrink-0 place-items-center rounded-md text-ink-3 transition-colors duration-150 hover:bg-paper-3 hover:text-ink'

/** The session folder, for relative media paths inside Markdown. */
export const SessionCwd = createContext<string | undefined>(undefined)

export type FileInfo = { exists: boolean; size?: number; mtime?: number }

/** Size and version of a local file; a remote URL is taken as there. Shared by a row and the list that filters rows. */
export const fileInfoQuery = (output: Output) => ({
  queryKey: ['file-info', output.path],
  queryFn: () => api<FileInfo>(`/api/files/info?path=${encodeURIComponent(output.path)}`),
  enabled: !output.remote,
  staleTime: 10_000,
  retry: false,
})

export function useFileInfo(output: Output) {
  return useQuery(fileInfoQuery(output))
}

/** Where the browser loads the file; `mtime` makes each version its own cacheable URL. */
export function fileUrl(output: Output, mtime?: number) {
  if (output.remote) return output.path
  return `/api/files?path=${encodeURIComponent(output.path)}${mtime ? `&v=${mtime}` : ''}`
}

export function revealFile(path: string) {
  return api('/api/files/reveal', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ path }) })
}

export function formatTime(seconds: number) {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00'
  const s = Math.floor(seconds % 60)
  const m = Math.floor(seconds / 60) % 60
  const h = Math.floor(seconds / 3600)
  const ss = String(s).padStart(2, '0')
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`
}

export function formatSize(bytes?: number) {
  if (bytes === undefined) return ''
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(0)} KB`
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1)} MB`
  return `${(bytes / 1024 ** 3).toFixed(2)} GB`
}

let playing: HTMLMediaElement | undefined

/** One video or song at a time: starting one pauses whatever played before. */
export function claimPlayback(el: HTMLMediaElement) {
  if (playing && playing !== el && !playing.paused) playing.pause()
  playing = el
}
