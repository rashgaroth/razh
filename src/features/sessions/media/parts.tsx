import IconReveal from '~icons/solar/folder-open-bold-duotone'
import IconOpen from '~icons/solar/square-top-down-bold-duotone'
import type { Output } from '@/lib/outputs'
import { fileUrl, formatSize, iconButton, revealFile, type FileInfo } from './shared'

/** Reveal in Finder and Open in a tab: the two things every media card offers. */
export function MediaActions({ output, info }: { output: Output; info?: FileInfo }) {
  return (
    <span className="flex shrink-0 items-center">
      {!output.remote && (
        <button type="button" onClick={() => void revealFile(output.path)} aria-label={`Show ${output.name} in Finder`} className={iconButton}>
          <IconReveal className="size-3.5" />
        </button>
      )}
      <a href={fileUrl(output, info?.mtime)} target="_blank" rel="noreferrer" aria-label={`Open ${output.name} in a new tab`} className={iconButton}>
        <IconOpen className="size-3.5" />
      </a>
    </span>
  )
}

/** The name and size line under an image or video. */
export function MediaFooter({ output, info, detail }: { output: Output; info?: FileInfo; detail?: string }) {
  const meta = [detail, formatSize(info?.size)].filter(Boolean).join(' · ')
  return (
    <span className="flex items-center gap-2 py-1 pr-1 pl-3">
      <span className="min-w-0 flex-1 truncate font-mono text-2xs text-ink-2">{output.name}</span>
      {meta && <span className="shrink-0 text-2xs text-ink-3 tabular">{meta}</span>}
      <MediaActions output={output} info={info} />
    </span>
  )
}

