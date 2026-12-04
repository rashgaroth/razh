import { useQuery } from '@tanstack/react-query'
import IconFolder from '~icons/solar/folder-2-bold-duotone'
import { api } from '@/lib/api'
import { tilde } from '@/lib/format'
import { FolderPopover } from '../FolderPopover'

/** The schedule's folder as a full-width row that opens the folder list. */
export function FolderField({ value, onChange }: { value: string; onChange: (path: string) => void }) {
  const places = useQuery({ queryKey: ['places'], queryFn: () => api<{ home: string }>('/api/fs/places') })
  return (
    <FolderPopover value={value} onChange={onChange}>
      <button
        type="button"
        aria-label={`Folder: ${tilde(value, places.data?.home)}. Change`}
        className="squircle pressable flex h-8 w-full items-center gap-2 rounded-md bg-paper-2 px-2.5 text-left hover:bg-paper-3 data-[state=open]:bg-paper-3"
      >
        <IconFolder className="size-3.5 shrink-0 text-ink-3" />
        {/* rtl keeps the folder end of a long path visible; the bidi isolate keeps `~/` in place. */}
        <span className="min-w-0 flex-1 truncate text-left font-mono text-xs" dir="rtl">
          <bdi>{tilde(value, places.data?.home)}</bdi>
        </span>
      </button>
    </FolderPopover>
  )
}
