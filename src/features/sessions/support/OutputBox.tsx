import { useMutation } from '@tanstack/react-query'
import { AnimatePresence, motion } from 'motion/react'
import { useState } from 'react'
import IconOutput from '~icons/solar/gallery-wide-bold-duotone'
import IconImage from '~icons/solar/gallery-bold-duotone'
import IconVideo from '~icons/solar/clapperboard-play-bold-duotone'
import IconAudio from '~icons/solar/music-note-2-bold-duotone'
import IconPdf from '~icons/solar/document-text-bold-duotone'
import IconOpen from '~icons/solar/square-top-down-bold-duotone'
import IconTrash from '~icons/solar/trash-bin-trash-bold-duotone'
import { api } from '@/lib/api'
import { shortPath } from '@/lib/format'
import type { MediaKind, Output } from '@/lib/outputs'
import { cn } from '@/lib/utils'
import { useTrashed } from '@/stores/trashed'
import { MediaCard } from '../media/MediaCard'
import { ease, fileUrl, formatSize, useFileInfo } from '../media/shared'
import { Box } from './Box'
import { HUE } from './hue'

const ICONS: Record<MediaKind, typeof IconImage> = { image: IconImage, video: IconVideo, audio: IconAudio, pdf: IconPdf }
const LABEL: Record<MediaKind, string> = { image: 'Image', video: 'Video', audio: 'Audio', pdf: 'PDF' }

function Thumb({ output, mtime }: { output: Output; mtime?: number }) {
  const Icon = ICONS[output.kind]
  return (
    <span className="squircle grid size-8 shrink-0 place-items-center overflow-hidden rounded-md bg-paper-2">
      {output.kind === 'image' ? (
        <img src={fileUrl(output, mtime)} alt="" loading="lazy" decoding="async" className="size-full object-cover" />
      ) : (
        <Icon className="size-4 text-ink-3" aria-hidden />
      )}
    </span>
  )
}

function Row({ output, cwd, open, onToggle }: { output: Output; cwd?: string; open: boolean; onToggle: () => void }) {
  const info = useFileInfo(output)
  const parent = output.path.slice(0, -output.name.length - 1)
  // Inside the project, the folder reads relative to it; elsewhere, from home.
  const dir = output.remote ? new URL(output.path).host : cwd && (parent === cwd || parent.startsWith(`${cwd}/`)) ? parent.slice(cwd.length + 1) || './' : shortPath(parent)
  const meta = [LABEL[output.kind], formatSize(info.data?.size), dir].filter(Boolean).join(' · ')
  // Straight to the Trash, no confirm: the file stays recoverable there.
  const trash = useMutation({
    mutationFn: () => api('/api/files/trash', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ path: output.path }) }),
    onSuccess: () => useTrashed.getState().add(output.path),
  })
  const failed = trash.error?.message.replace(/^\d{3}\s+/, '').replace(/^\{"error":"(.*)"\}$/, '$1')
  const body = (
    <>
      <Thumb output={output} mtime={info.data?.mtime} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-xs font-medium">{output.name}</span>
        <span className={cn('block truncate text-2xs', failed ? 'text-error' : 'text-ink-3')}>{failed ?? meta}</span>
      </span>
    </>
  )
  const row = 'pressable flex w-full items-center gap-2.5 px-3 py-1.5 text-left transition-colors duration-150 hover:bg-paper-2 group-hover/row:bg-paper-2'
  // Shows on hover or focus, over the row's end; a remote file has nothing to delete. Missing files never list (SupportPanel).
  const remove = !output.remote && (
    <button
      type="button"
      onClick={() => trash.mutate()}
      disabled={trash.isPending}
      aria-label={`Move ${output.name} to the Trash`}
      className={cn(
        'squircle pressable absolute top-1/2 right-2 grid size-7 -translate-y-1/2 place-items-center rounded-md bg-paper-2 text-ink-3',
        'opacity-0 transition-[opacity,color,background-color] duration-150 group-hover/row:opacity-100 focus-visible:opacity-100',
        'hover:bg-error/12 hover:text-error disabled:opacity-100',
      )}
    >
      <IconTrash className="size-3.5" />
    </button>
  )

  // A PDF opens in its own tab rather than in place.
  if (output.kind === 'pdf')
    return (
      <motion.li exit={{ height: 0, opacity: 0, transition: { duration: 0.16, ease } }} className="group/row relative overflow-hidden">
        <a href={fileUrl(output, info.data?.mtime)} target="_blank" rel="noreferrer" className={cn(row, 'group')}>
          {body}
          <IconOpen className="size-3.5 shrink-0 text-ink-3 transition-colors duration-150 group-hover:text-ink" aria-hidden />
          <span className="sr-only">(opens in a new tab)</span>
        </a>
        {remove}
      </motion.li>
    )

  return (
    <motion.li exit={{ height: 0, opacity: 0, transition: { duration: 0.16, ease } }} className="group/row relative overflow-hidden">
      <button type="button" onClick={onToggle} aria-expanded={open} className={cn(row, open && 'bg-paper-2')}>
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
      {remove}
    </motion.li>
  )
}

/** Media the session made or pointed to, newest first; a row opens its player in place, one at a time, and can go to the Trash. */
export function OutputBox({ outputs, cwd }: { outputs: Output[]; cwd?: string }) {
  const [openPath, setOpenPath] = useState<string>()
  return (
    <Box icon={IconOutput} hue={HUE.output} title="Output" meta={`${outputs.length} ${outputs.length === 1 ? 'file' : 'files'}`}>
      <ul className="py-1">
        <AnimatePresence initial={false}>
          {outputs.map((o) => (
            <Row key={o.path} output={o} cwd={cwd} open={openPath === o.path} onToggle={() => setOpenPath(openPath === o.path ? undefined : o.path)} />
          ))}
        </AnimatePresence>
      </ul>
    </Box>
  )
}
