import { useState } from 'react'
import IconClose from '~icons/solar/close-circle-bold-duotone'
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import type { Output } from '@/lib/outputs'
import { cn } from '@/lib/utils'
import { MediaActions, MediaFooter } from './parts'
import { fileUrl, iconButton, type FileInfo } from './shared'

/**
 * An image at its own ratio on a quiet tile. It fades in from a slight blur
 * once decoded, and opens full size in a centered viewer. Built from spans so
 * it can also sit inside a Markdown paragraph.
 */
export function ImageCard({ output, info, compact = false }: { output: Output; info?: FileInfo; compact?: boolean }) {
  const [loaded, setLoaded] = useState(false)
  const [failed, setFailed] = useState(false)
  const [open, setOpen] = useState(false)
  const [size, setSize] = useState<string>()
  const src = fileUrl(output, info?.mtime)

  return (
    <span className={cn('squircle inline-flex max-w-full flex-col overflow-hidden rounded-lg bg-paper-2 align-top', compact ? 'w-56' : 'w-fit')}>
      <button
        type="button"
        onClick={() => setOpen(true)}
        disabled={failed}
        aria-label={`View ${output.name}`}
        className={cn('relative block cursor-zoom-in bg-paper-3 disabled:cursor-default', !loaded && (compact ? 'h-40' : 'h-48 w-72'))}
      >
        {failed ? (
          <span className="grid size-full place-items-center p-4 text-2xs text-ink-3">Could not load this image</span>
        ) : (
          <img
            src={src}
            alt={output.name}
            loading="lazy"
            decoding="async"
            onLoad={(e) => {
              setLoaded(true)
              setSize(`${e.currentTarget.naturalWidth} × ${e.currentTarget.naturalHeight}`)
            }}
            onError={() => setFailed(true)}
            className={cn(
              'block max-w-full object-contain transition-[opacity,filter] duration-200 ease-out',
              compact ? 'h-40 w-56 object-cover' : 'max-h-80',
              loaded ? 'opacity-100 blur-0' : 'opacity-0 blur-[2px]',
            )}
          />
        )}
      </button>
      <MediaFooter output={output} info={info} detail={compact ? undefined : size} />

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          showCloseButton={false}
          className="w-auto max-w-[92vw] gap-2 border-none bg-transparent p-0 shadow-none sm:max-w-[92vw]"
          onClick={(e) => e.target === e.currentTarget && setOpen(false)}
        >
          <img src={src} alt={output.name} className="squircle mx-auto max-h-[82vh] max-w-full rounded-lg bg-paper object-contain ring-1 ring-hairline" />
          <span className="squircle mx-auto flex max-w-full items-center gap-3 rounded-md bg-paper py-1 pr-1 pl-3 ring-1 ring-hairline">
            <DialogTitle className="min-w-0 truncate font-mono text-xs font-normal">{output.name}</DialogTitle>
            <DialogDescription className="shrink-0 text-2xs text-ink-3 tabular">{size ?? ''}</DialogDescription>
            <MediaActions output={output} info={info} />
            <DialogClose className={iconButton}>
              <IconClose className="size-4" aria-hidden />
              <span className="sr-only">Close</span>
            </DialogClose>
          </span>
        </DialogContent>
      </Dialog>
    </span>
  )
}
