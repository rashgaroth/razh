import { useQuery } from '@tanstack/react-query'
import IconFolder from '~icons/solar/folder-2-bold-duotone'
import IconAdd from '~icons/solar/add-circle-bold-duotone'
import IconRemove from '~icons/solar/close-circle-bold-duotone'
import { FolderPopover } from '@/features/schedules/FolderPopover'
import { api } from '@/lib/api'
import { tilde } from '@/lib/format'
import { MAX_FOLDERS } from '../model'

/** A workspace's folders: one row each, changed or removed in place, plus an Add row until there are three. */
export function FoldersField({ value, onChange }: { value: string[]; onChange: (folders: string[]) => void }) {
  const places = useQuery({ queryKey: ['places'], queryFn: () => api<{ home: string }>('/api/fs/places') })
  const home = places.data?.home
  return (
    <ul className="space-y-1">
      {value.map((folder, i) => (
        <li key={folder} className="flex items-center gap-1">
          <FolderPopover value={folder} onChange={(next) => !value.includes(next) && onChange(value.map((f, j) => (j === i ? next : f)))}>
            <button
              type="button"
              aria-label={`Folder: ${tilde(folder, home)}. Change`}
              className="squircle pressable flex h-8 min-w-0 flex-1 items-center gap-2 rounded-md bg-paper-2 px-2.5 text-left hover:bg-paper-3 data-[state=open]:bg-paper-3"
            >
              <IconFolder className="size-3.5 shrink-0 text-ink-3" />
              {/* rtl keeps the folder end of a long path visible; the bidi isolate keeps `~/` in place. */}
              <span className="min-w-0 flex-1 truncate font-mono text-xs" dir="rtl">
                <bdi>{tilde(folder, home)}</bdi>
              </span>
            </button>
          </FolderPopover>
          {value.length > 1 && (
            <button
              type="button"
              aria-label={`Remove ${tilde(folder, home)}`}
              onClick={() => onChange(value.filter((f) => f !== folder))}
              className="squircle pressable grid size-8 shrink-0 place-items-center rounded-md text-ink-3 transition-colors duration-150 hover:bg-paper-2 hover:text-error"
            >
              <IconRemove className="size-4" />
            </button>
          )}
        </li>
      ))}
      {value.length < MAX_FOLDERS && (
        <li>
          <FolderPopover onChange={(next) => !value.includes(next) && onChange([...value, next])}>
            <button
              type="button"
              className="squircle pressable flex h-8 w-full items-center gap-2 rounded-md px-2.5 text-xs text-ink-3 ring-1 ring-hairline ring-inset transition-colors duration-150 hover:bg-paper-2 hover:text-ink data-[state=open]:bg-paper-2"
            >
              <IconAdd className="size-3.5" />
              {value.length ? `Add a folder (${value.length} of ${MAX_FOLDERS})` : 'Pick a folder'}
            </button>
          </FolderPopover>
        </li>
      )}
    </ul>
  )
}
