import IconFolder from '~icons/solar/folder-2-bold-duotone'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { projectName, tilde } from '@/lib/format'
import { cn } from '@/lib/utils'
import { FolderPopover } from '../FolderPopover'

/** The talk's folder as a quiet chip in the field's toolbar; the schedule it makes runs there. */
export function FolderChip({ value, home, onChange, compact }: { value?: string; home?: string; onChange: (path: string) => void; compact?: boolean }) {
  const name = !value ? 'Folder' : value === home ? 'Home' : projectName(value)
  return (
    <Tooltip>
      <FolderPopover value={value} onChange={onChange}>
        <TooltipTrigger asChild>
          <button
            type="button"
            aria-label={`Folder: ${value ? tilde(value, home) : 'none'}. Change`}
            className={cn(
              'squircle pressable inline-flex max-w-56 items-center gap-1.5 rounded-md text-ink-2 transition-colors duration-150 hover:bg-paper-3 data-[state=open]:bg-paper-3',
              compact ? 'h-6 px-1.5 text-2xs' : 'h-7 px-2 text-xs',
            )}
          >
            <IconFolder className={cn('shrink-0 text-ink-3', compact ? 'size-3' : 'size-3.5')} />
            <span className="truncate">{name}</span>
          </button>
        </TooltipTrigger>
      </FolderPopover>
      <TooltipContent side="bottom">
        <span className="font-mono">{value ? tilde(value, home) : 'Pick a folder'}</span>
      </TooltipContent>
    </Tooltip>
  )
}
