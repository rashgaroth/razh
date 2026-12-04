import { useState } from 'react'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { projectName } from '@/lib/format'
import { cn } from '@/lib/utils'
import { tagOf, useFolderTags } from './folderTags'
import { TagSwatches } from './TagSwatches'

/** A folder's tag as a small dot; nothing when untagged. */
export function TagDot({ path, className }: { path?: string; className?: string }) {
  const { colorOf } = useFolderTags()
  const tag = tagOf(colorOf(path))
  if (!tag) return null
  return <span role="img" aria-label={`${tag.label} tag`} className={cn('size-2 shrink-0 rounded-full', tag.dot, className)} />
}

/**
 * The tag of the open session's folder, in the chat header: its dot, or a
 * hollow one (shown on hover) when untagged. Pressing it opens the colors.
 */
export function FolderTagPicker({ path }: { path: string }) {
  const { colorOf, setColor } = useFolderTags()
  const [open, setOpen] = useState(false)
  const color = colorOf(path)
  const tag = tagOf(color)
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={tag ? `${tag.label} tag on ${projectName(path)}. Change` : `Tag ${projectName(path)} with a color`}
          className={cn(
            'pressable grid size-4 shrink-0 place-items-center rounded-full transition-opacity duration-150',
            !tag && !open && 'opacity-0 group-hover/header:opacity-100 focus-visible:opacity-100',
          )}
        >
          <span className={cn('size-2 rounded-full transition-colors duration-200', tag ? tag.dot : 'ring-1 ring-inset ring-ink-3')} />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" sideOffset={8} className="squircle w-auto rounded-lg border-hairline bg-paper p-2.5 shadow-none">
        <p className="mb-2 text-2xs font-medium text-ink-3">
          Tag <span className="text-ink">{projectName(path)}</span>
        </p>
        <TagSwatches
          value={color}
          onPick={(c) => {
            setColor(path, c)
            setOpen(false)
          }}
        />
        <p className="mt-2 max-w-[24ch] text-2xs text-ink-3">Every session in this folder shows it.</p>
      </PopoverContent>
    </Popover>
  )
}
