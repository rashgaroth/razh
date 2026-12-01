import { AnimatePresence, motion } from 'motion/react'
import { useState } from 'react'
import IconOutput from '~icons/solar/gallery-wide-bold-duotone'
import IconImage from '~icons/solar/gallery-bold-duotone'
import IconVideo from '~icons/solar/clapperboard-play-bold-duotone'
import IconAudio from '~icons/solar/music-note-2-bold-duotone'
import IconPdf from '~icons/solar/document-text-bold-duotone'
import IconOpen from '~icons/solar/square-top-down-bold-duotone'
import { shortPath } from '@/lib/format'
import type { MediaKind, Output } from '@/lib/outputs'
import { cn } from '@/lib/utils'
import { MediaCard } from '../media/MediaCard'
import { ease, fileUrl, formatSize, useFileInfo } from '../media/shared'
import { Box } from './Box'

const ICONS: Record<MediaKind, typeof IconImage> = { image: IconImage, video: IconVideo, audio: IconAudio, pdf: IconPdf }
const LABEL: Record<MediaKind, string> = { image: 'Image', video: 'Video', audio: 'Audio', pdf: 'PDF' }

function Thumb({ output, mtime, missing }: { output: Output; mtime?: number; missing: boolean }) {
  const Icon = ICONS[output.kind]
  return (
    <span className="squircle grid size-8 shrink-0 place-items-center overflow-hidden rounded-md bg-paper-2">
      {output.kind === 'image' && !missing ? (
        <img src={fileUrl(output, mtime)} alt="" loading="lazy" decoding="async" className="size-full object-cover" />
      ) : (
        <Icon className="size-4 text-ink-3" aria-hidden />
      )}
    </span>
  )
}

function Row({ output, cwd, open, onToggle }: { output: Output; cwd?: string; open: boolean; onToggle: () => void }) {
  const info = useFileInfo(output)
  const missing = info.data?.exists === false
  const parent = output.path.slice(0, -output.name.length - 1)
  // Inside the project, the folder reads relative to it; elsewhere, from home.
  const dir = output.remote ? new URL(output.path).host : cwd && (parent === cwd || parent.startsWith(`${cwd}/`)) ? parent.slice(cwd.length + 1) || './' : shortPath(parent)
  const meta = [missing ? 'Missing' : LABEL[output.kind], formatSize(info.data?.size), dir].filter(Boolean).join(' · ')
  const body = (
    <>
      <Thumb output={output} mtime={info.data?.mtime} missing={missing} />
      <span className="min-w-0 flex-1">
        <span className={cn('block truncate text-xs font-medium', missing && 'text-ink-3')}>{output.name}</span>
        <span className="block truncate text-2xs text-ink-3">{meta}</span>
      </span>
    </>
  )
  const row = 'pressable flex w-full items-center gap-2.5 px-3 py-1.5 text-left transition-colors duration-150 hover:bg-paper-2'

  // A PDF opens in its own tab rather than in place.
  if (output.kind === 'pdf' && !missing)
    return (
      <li>
        <a href={fileUrl(output, info.data?.mtime)} target="_blank" rel="noreferrer" className={cn(row, 'group')}>
          {body}
          <IconOpen className="size-3.5 shrink-0 text-ink-3 transition-colors duration-150 group-hover:text-ink" aria-hidden />
          <span className="sr-only">(opens in a new tab)</span>
        </a>
      </li>
    )

  return (
    <li>
      <button type="button" onClick={onToggle} aria-expanded={open} disabled={missing} className={cn(row, open && 'bg-paper-2', 'disabled:hover:bg-transparent')}>
        {body}
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.22, ease }}
            className="overflow-hidden"
          >
            <div className="px-2 pt-1 pb-2 [&>*]:max-w-full">
              <MediaCard output={output} />
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </li>
  )
}

/** Media the session made or pointed to, newest first; a row opens its player in place, one at a time. */
export function OutputBox({ outputs, cwd }: { outputs: Output[]; cwd?: string }) {
  const [openPath, setOpenPath] = useState<string>()
  return (
    <Box icon={IconOutput} title="Output" meta={`${outputs.length} ${outputs.length === 1 ? 'file' : 'files'}`}>
      <ul className="py-1">
        {outputs.map((o) => (
          <Row key={o.path} output={o} cwd={cwd} open={openPath === o.path} onToggle={() => setOpenPath(openPath === o.path ? undefined : o.path)} />
        ))}
      </ul>
    </Box>
  )
}
