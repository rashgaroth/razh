import { useState } from 'react'
import IconDown from '~icons/solar/alt-arrow-down-linear'
import { UnreadDot } from '@/components/UnreadDot'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useSeen } from '@/features/sessions/list/unread'
import { timeAgo } from '@/lib/format'
import { RunList } from '../detail/RunList'
import { unreadRun, type Run } from '../model'
import { RunState } from '../RunState'

/**
 * Which run's chat is open: the trigger says its state and when it fired, the
 * popover lists every run. A dot on the trigger means another run wants a look.
 */
export function RunPicker({ runs, open, onOpen }: { runs: Run[]; open?: string; onOpen: (sessionId: string) => void }) {
  const [shown, setShown] = useState(false)
  const seen = useSeen()
  const current = runs.find((r) => r.sessionId === open)
  const elsewhere = runs.some((r) => r.sessionId !== open && (r.status === 'waiting' || unreadRun(r, seen)))

  return (
    <Popover open={shown} onOpenChange={setShown}>
      <PopoverTrigger
        aria-label={`Runs, ${runs.length}${elsewhere ? ', another run to look at' : ''}`}
        className="squircle pressable relative inline-flex h-7 shrink-0 items-center gap-1.5 rounded-full bg-paper-2 pr-2 pl-2.5 text-2xs transition-colors duration-150 hover:bg-paper-3 data-[state=open]:bg-paper-3"
      >
        {current ? (
          <>
            <RunState status={current.status} />
            <span className="text-ink-3 tabular">{timeAgo(current.firedAt)}</span>
          </>
        ) : (
          <span className="font-medium text-ink-2">
            Runs <span className="text-ink-3 tabular">{runs.length}</span>
          </span>
        )}
        <IconDown className="size-3 text-ink-3" aria-hidden />
        <UnreadDot show={elsewhere} label="Another run to look at" className="absolute -top-0.5 -right-0.5 ring-2 ring-paper" />
      </PopoverTrigger>
      <PopoverContent align="end" sideOffset={6} className="squircle w-80 rounded-lg border-hairline bg-paper p-1.5 shadow-none">
        <p className="flex px-2 pt-1 pb-1.5 text-2xs font-medium tracking-wide text-ink-3 uppercase">
          Runs
          <span className="ml-auto tabular">{runs.length}</span>
        </p>
        <div className="max-h-[min(26rem,60vh)] overflow-y-auto">
          <RunList
            runs={runs}
            open={open}
            onOpen={(sessionId) => {
              onOpen(sessionId)
              setShown(false)
            }}
          />
        </div>
      </PopoverContent>
    </Popover>
  )
}
