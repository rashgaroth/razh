import { useState, type ReactNode } from 'react'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { FolderCommand } from '@/features/sessions/list/FolderCommand'
import { projectName } from '@/lib/format'

/**
 * The folder a schedule (or a talk with Scheduler) works in, picked with the
 * same list as the sidebar's new-session button: known folders, a typed path,
 * home or the macOS dialog. `children` is the trigger.
 */
export function FolderPopover({ value, onChange, children, align = 'start' }: { value?: string; onChange: (path: string) => void; children: ReactNode; align?: 'start' | 'end' }) {
  const [open, setOpen] = useState(false)
  const [problem, setProblem] = useState<string>()
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>{children}</PopoverTrigger>
      <PopoverContent align={align} sideOffset={6} className="squircle w-80 overflow-hidden rounded-lg border-hairline bg-paper p-0 shadow-none">
        <FolderCommand
          here={value}
          hereLabel={
            value && (
              <>
                Keep <span className="font-semibold">{projectName(value)}</span>
              </>
            )
          }
          home
          verb="Use"
          pickLabel="picks"
          footer={problem && <span className="min-w-0 truncate text-error">{problem}</span>}
          onPick={(path) => {
            setOpen(false)
            setProblem(undefined)
            if (path !== value) onChange(path)
          }}
          onNotice={setProblem}
        />
      </PopoverContent>
    </Popover>
  )
}
