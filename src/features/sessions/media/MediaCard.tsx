import IconMissing from '~icons/solar/file-corrupted-bold-duotone'
import IconPdf from '~icons/solar/document-text-bold-duotone'
import type { Output } from './outputs'
import { cn } from '@/lib/utils'
import { AudioPlayer } from './AudioPlayer'
import { ImageCard } from './ImageCard'
import { MediaActions } from './parts'
import { fileUrl, formatSize, useFileInfo, type FileInfo } from './shared'
import { VideoPlayer } from './VideoPlayer'

function Missing({ output }: { output: Output }) {
  return (
    <div className="squircle flex w-full max-w-md items-center gap-3 rounded-lg bg-paper-2 px-3 py-2.5">
      <IconMissing className="size-5 shrink-0 text-ink-3" aria-hidden />
      <span className="min-w-0">
        <span className="block truncate font-mono text-2xs text-ink-2">{output.name}</span>
        <span className="block truncate text-2xs text-ink-3">Not at {output.path} anymore</span>
      </span>
    </div>
  )
}

/** A PDF opens in its own tab from anywhere on the card; Finder and the tab are also offered at its end, like every media card. */
function PdfCard({ output, info }: { output: Output; info?: FileInfo }) {
  return (
    <div className="squircle flex w-full max-w-md items-center gap-2 rounded-lg bg-paper-2 p-2 pr-1.5 transition-colors duration-150 has-[a:hover]:bg-paper-3">
      <a href={fileUrl(output, info?.mtime)} target="_blank" rel="noreferrer" className="pressable flex min-w-0 flex-1 items-center gap-3">
        <span className="squircle relative grid h-11 w-9 shrink-0 place-items-center rounded-md bg-paper ring-1 ring-hairline ring-inset">
          <IconPdf className="size-4 text-ink-3" aria-hidden />
          <span className="absolute bottom-1 text-[9px] leading-none font-semibold tracking-wide text-ink-3">PDF</span>
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-xs font-medium">{output.name}</span>
          <span className="block truncate text-2xs text-ink-3 tabular">{[formatSize(info?.size), 'Opens in a new tab'].filter(Boolean).join(' · ')}</span>
        </span>
      </a>
      <MediaActions output={output} info={info} />
    </div>
  )
}

/** One output, drawn by kind, or a quiet note when the file is gone. */
export function MediaCard({ output, compact = false }: { output: Output; compact?: boolean }) {
  const info = useFileInfo(output)
  if (info.data && !info.data.exists) return <Missing output={output} />
  const data = output.remote ? undefined : info.data
  // Wait for the version so the URL (and its cache entry) is stable from the first request.
  if (!output.remote && !data) return <div className={cn('squircle rounded-lg bg-paper-2', output.kind === 'audio' || output.kind === 'pdf' ? 'h-14 max-w-md' : 'h-40 max-w-sm')} />
  switch (output.kind) {
    case 'image':
      return <ImageCard output={output} info={data} compact={compact} />
    case 'video':
      return <VideoPlayer output={output} info={data} />
    case 'audio':
      return <AudioPlayer output={output} info={data} />
    case 'pdf':
      return <PdfCard output={output} info={data} />
  }
}

/** Media a message names, under its text: images side by side, the rest stacked. */
export function OutputStrip({ outputs }: { outputs: Output[] }) {
  if (!outputs.length) return null
  const images = outputs.filter((o) => o.kind === 'image')
  const rest = outputs.filter((o) => o.kind !== 'image')
  return (
    <div className="mt-2 space-y-2">
      {images.length > 0 && (
        <div className="flex flex-wrap items-start gap-2">
          {images.map((o) => (
            <MediaCard key={o.path} output={o} compact={images.length > 1} />
          ))}
        </div>
      )}
      {rest.map((o) => (
        <MediaCard key={o.path} output={o} />
      ))}
    </div>
  )
}
