import { useState, type CSSProperties } from 'react'
import IconImage from '~icons/solar/gallery-bold-duotone'
import IconOpen from '~icons/solar/square-top-down-bold-duotone'
import IconClose from '~icons/solar/close-circle-bold-duotone'
import IconDocument from '~icons/solar/document-text-bold-duotone'
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { cn } from '@/lib/utils'
import { lineCount, PASTE_HUE, PastedTextDialog } from './PastedText'

/** `url` previews an image that has not reached the server yet (an optimistic message). */
export type ChatImage = { id?: string; url?: string; name: string }

const src = (id: string) => `/api/images/${id}`

/**
 * One pasted image as a chip: a thumbnail and its name. Clicking opens the
 * image full size. `inline` sits in a line of text, where the CLI's
 * "[Image #N]" marker was, without pushing the lines apart; `photo` shows the
 * image itself, as a messenger does.
 */
export function ImageChip({ image, inline = false, photo = false }: { image: ChatImage; inline?: boolean; photo?: boolean }) {
  const [failed, setFailed] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const [open, setOpen] = useState(false)
  const [size, setSize] = useState<string>()
  const usable = (!!image.id || !!image.url) && !failed
  const href = image.url ?? src(image.id!)

  return (
    <>
      {photo && usable ? (
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label={`View ${image.name}`}
          className="pressable squircle block overflow-hidden rounded-lg bg-paper-3 ring-1 ring-hairline ring-inset"
        >
          <img
            src={href}
            alt=""
            loading="lazy"
            decoding="async"
            onLoad={() => setLoaded(true)}
            onError={() => setFailed(true)}
            className={cn('max-h-72 w-full min-w-24 object-cover transition-opacity duration-200 ease-out', loaded ? 'opacity-100' : 'opacity-0')}
          />
        </button>
      ) : (
      <button
        type="button"
        onClick={() => setOpen(true)}
        disabled={!usable}
        aria-label={usable ? `View ${image.name}` : `${image.name} (not available)`}
        className={cn(
          'pressable squircle inline-flex items-center rounded-md bg-paper ring-1 ring-hairline transition-colors duration-150 ring-inset hover:bg-paper-3 disabled:cursor-default disabled:hover:bg-paper',
          inline ? '-my-1 mx-0.5 h-6 gap-1.5 py-0.5 pr-2 pl-0.5 align-middle' : 'h-8 gap-2 py-1 pr-2.5 pl-1',
        )}
      >
        <span
          className={cn(
            'relative grid shrink-0 place-items-center overflow-hidden bg-paper-3',
            inline ? 'h-5 w-7 rounded-[5px]' : 'h-6 w-9 rounded-sm',
          )}
        >
          {usable ? (
            <img
              src={href}
              alt=""
              loading="lazy"
              decoding="async"
              onLoad={() => setLoaded(true)}
              onError={() => setFailed(true)}
              className={cn('size-full object-cover transition-opacity duration-200 ease-out', loaded ? 'opacity-100' : 'opacity-0')}
            />
          ) : (
            <IconImage className="size-3.5 text-ink-3" aria-hidden />
          )}
        </span>
        <span className={cn('text-2xs font-medium whitespace-nowrap', usable ? 'text-ink' : 'text-ink-3')}>{image.name}</span>
      </button>
      )}
      {usable && (
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogContent
            showCloseButton={false}
            className="w-auto max-w-[92vw] gap-2 border-none bg-transparent p-0 shadow-none sm:max-w-[92vw]"
            onClick={(e) => e.target === e.currentTarget && setOpen(false)}
          >
            <img
              src={href}
              alt={image.name}
              onLoad={(e) => setSize(`${e.currentTarget.naturalWidth} × ${e.currentTarget.naturalHeight}`)}
              className="squircle mx-auto max-h-[82vh] max-w-full rounded-lg bg-paper object-contain ring-1 ring-hairline"
            />
            <div className="squircle mx-auto flex items-center gap-3 rounded-md bg-paper py-1 pr-1 pl-3 ring-1 ring-hairline">
              <DialogTitle className="text-xs font-medium">{image.name}</DialogTitle>
              <DialogDescription className="text-2xs text-ink-3 tabular">{size ?? 'Loading…'}</DialogDescription>
              <a
                href={href}
                target="_blank"
                rel="noreferrer"
                className="pressable inline-flex items-center gap-1 rounded-sm px-1.5 py-1 text-2xs text-ink-2 transition-colors duration-150 hover:bg-paper-2 hover:text-ink"
              >
                <IconOpen className="size-3.5" aria-hidden />
                Open
              </a>
              <DialogClose className="pressable grid size-7 place-items-center rounded-sm text-ink-3 transition-colors duration-150 hover:bg-paper-2 hover:text-ink">
                <IconClose className="size-4" aria-hidden />
                <span className="sr-only">Close</span>
              </DialogClose>
            </div>
          </DialogContent>
        </Dialog>
      )}
    </>
  )
}

/**
 * A document sent with a message. A PDF shows its name only (the bytes stay in
 * the transcript); a long paste carries its `text` and opens it on click.
 */
export function DocumentChip({ title, text }: { title?: string; text?: string }) {
  const [open, setOpen] = useState(false)
  const chip = 'squircle inline-flex h-8 items-center gap-2 rounded-md bg-paper py-1 pr-2.5 pl-1 ring-1 ring-hairline ring-inset'
  if (text === undefined)
    return (
      <span className={chip}>
        <span className="grid h-6 w-9 shrink-0 place-items-center rounded-sm bg-paper-3">
          <IconDocument className="size-3.5 text-ink-3" aria-hidden />
        </span>
        <span className="text-2xs font-medium whitespace-nowrap">{title ?? 'PDF'}</span>
      </span>
    )
  const name = title ?? 'Pasted text'
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} aria-label={`View ${name}`} className={cn(chip, 'pressable transition-colors duration-150 hover:bg-paper-3')}>
        <span className="hue-tile grid h-6 w-9 shrink-0 place-items-center rounded-sm" style={{ '--h': PASTE_HUE } as CSSProperties}>
          <IconDocument className="box-icon size-3.5" aria-hidden />
        </span>
        <span className="text-2xs font-medium whitespace-nowrap">{name}</span>
        <span className="text-2xs whitespace-nowrap text-ink-3 tabular">{lineCount(text)}</span>
      </button>
      <PastedTextDialog name={name} text={text} open={open} onOpenChange={setOpen} />
    </>
  )
}

/** Images the text never mentions, as a row of chips under the message. */
export function ImageChips({ images }: { images: ChatImage[] }) {
  return (
    <div className="flex flex-wrap gap-1.5 pt-1.5 first:pt-0">
      {images.map((image, i) => (
        <ImageChip key={i} image={image} />
      ))}
    </div>
  )
}
