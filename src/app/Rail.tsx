import { DndContext, PointerSensor, closestCenter, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core'
import { restrictToVerticalAxis } from '@dnd-kit/modifiers'
import { SortableContext, arrayMove, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { AnimatePresence, motion } from 'motion/react'
import { useState, type CSSProperties, type ComponentType, type SVGProps } from 'react'
import IconSchedules from '~icons/solar/alarm-bold-duotone'
import IconAnalytics from '~icons/solar/chart-2-bold-duotone'
import IconSessions from '~icons/solar/chat-round-dots-bold-duotone'
import IconMoon from '~icons/solar/moon-bold-duotone'
import IconNew from '~icons/solar/add-circle-bold-duotone'
import IconTools from '~icons/solar/plug-circle-bold-duotone'
import IconSettings from '~icons/solar/settings-bold-duotone'
import IconSun from '~icons/solar/sun-2-bold-duotone'
import IconWorkspaces from '~icons/solar/layers-bold-duotone'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { UnreadDot } from '@/components/UnreadDot'
import { wantsLook, useSchedules } from '@/features/schedules/model'
import { useSeen } from '@/features/sessions/list/unread'
import { setTheme, useResolvedTheme } from '@/lib/theme'
import { useConnected } from '@/lib/ws'
import { cn } from '@/lib/utils'
import { UsageRings } from './UsageRings'

export type View = 'sessions' | 'new' | 'workspaces' | 'schedules' | 'analytics' | 'tools' | 'settings'

/** `hue` is the item's OKLCH hue: its icon color and, when active, its pill tint. */
type Item = { id: View; label: string; hue: number; Icon: ComponentType<SVGProps<SVGSVGElement>> }

const ITEMS: Record<View, Item> = {
  sessions: { id: 'sessions', label: 'Sessions', hue: 245, Icon: IconSessions },
  new: { id: 'new', label: 'New session', hue: 40, Icon: IconNew },
  workspaces: { id: 'workspaces', label: 'Workspaces', hue: 20, Icon: IconWorkspaces },
  schedules: { id: 'schedules', label: 'Schedules', hue: 140, Icon: IconSchedules },
  analytics: { id: 'analytics', label: 'Analytics', hue: 185, Icon: IconAnalytics },
  tools: { id: 'tools', label: 'MCP & Skills', hue: 95, Icon: IconTools },
  settings: { id: 'settings', label: 'Settings', hue: 305, Icon: IconSettings },
}

const ORDER_KEY = 'razh:rail-order'

function loadOrder(): View[] {
  const all = Object.keys(ITEMS) as View[]
  try {
    const saved = JSON.parse(localStorage.getItem(ORDER_KEY) ?? '[]') as View[]
    const known = saved.filter((v) => v in ITEMS)
    return [...known, ...all.filter((v) => !known.includes(v))]
  } catch {
    return all
  }
}

const press = { type: 'spring', duration: 0.35, bounce: 0.15 } as const

function RailButton({
  item,
  active,
  fromHue,
  dot,
  onSelect,
}: {
  item: Item
  active: boolean
  /** Something on this page wants the user (a schedule's run to read or approve). */
  dot?: string
  /** Hue of the item that was active before, so the pill's tint morphs from it. */
  fromHue: number
  onSelect: (v: View) => void
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: item.id })
  const { Icon } = item

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          ref={setNodeRef}
          type="button"
          aria-label={dot ? `${item.label}, ${dot}` : item.label}
          aria-current={active ? 'page' : undefined}
          onClick={() => onSelect(item.id)}
          style={{ transform: CSS.Translate.toString(transform), transition, '--h': item.hue } as CSSProperties}
          className={cn(
            'rail-btn pressable relative grid size-10 cursor-grab place-items-center rounded-lg outline-none active:cursor-grabbing',
            isDragging && 'z-10 scale-110',
          )}
          {...attributes}
          {...listeners}
        >
          {active && (
            <motion.span
              layoutId="rail-active"
              transition={press}
              style={{ '--h-from': fromHue } as CSSProperties}
              className="rail-pill squircle absolute inset-0 rounded-lg"
            />
          )}
          <Icon className="rail-icon relative size-6" />
          <UnreadDot show={!!dot} label={dot} className="absolute top-1 right-1 ring-2 ring-paper-2" />
        </button>
      </TooltipTrigger>
      <TooltipContent side="right">{dot ? `${item.label}: ${dot}` : item.label}</TooltipContent>
    </Tooltip>
  )
}

export function Rail({ view, onSelect }: { view: View; onSelect: (v: View) => void }) {
  const [order, setOrder] = useState(loadOrder)
  // The view that was active before this one; its hue is where the pill's tint starts.
  const [shown, setShown] = useState(view)
  const [from, setFrom] = useState(view)
  if (shown !== view) {
    setFrom(shown)
    setShown(view)
  }
  const theme = useResolvedTheme()
  const connected = useConnected()
  // A schedule's run that ended unread or waits on an approval marks Schedules, wherever the user is.
  const seen = useSeen()
  const schedules = useSchedules()
  const schedulesDot = schedules.data?.some((s) => wantsLook(s, seen)) ? 'a run to look at' : undefined
  // A small activation distance keeps plain clicks from turning into drags.
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }))

  function onDragEnd({ active, over }: DragEndEvent) {
    if (!over || active.id === over.id) return
    setOrder((prev) => {
      const next = arrayMove(prev, prev.indexOf(active.id as View), prev.indexOf(over.id as View))
      localStorage.setItem(ORDER_KEY, JSON.stringify(next))
      return next
    })
  }

  const ThemeIcon = theme === 'dark' ? IconSun : IconMoon

  return (
    <nav className="flex h-full w-14 shrink-0 flex-col items-center gap-1 bg-paper-2 py-3">
      <DndContext sensors={sensors} collisionDetection={closestCenter} modifiers={[restrictToVerticalAxis]} onDragEnd={onDragEnd}>
        <SortableContext items={order} strategy={verticalListSortingStrategy}>
          {order.map((id) => (
            <RailButton
              key={id}
              item={ITEMS[id]}
              active={view === id}
              fromHue={ITEMS[from].hue}
              dot={id === 'schedules' ? schedulesDot : undefined}
              onSelect={onSelect}
            />
          ))}
        </SortableContext>
      </DndContext>

      <div className="flex-1" />

      <UsageRings />

      <AnimatePresence>
        {!connected && (
          <Tooltip>
            <TooltipTrigger asChild>
              <motion.span
                role="status"
                aria-label="Disconnected from the local server, reconnecting"
                initial={{ opacity: 0, transform: 'scale(0.6)' }}
                animate={{ opacity: 1, transform: 'scale(1)' }}
                exit={{ opacity: 0, transform: 'scale(0.6)' }}
                transition={{ duration: 0.2, ease: [0.23, 1, 0.32, 1] }}
                className="mb-1 grid size-10 place-items-center"
              >
                <span className="relative grid size-2 place-items-center">
                  <span className="absolute inset-0 rounded-full bg-error motion-safe:animate-[breathe_1.6s_var(--ease-in-out)_infinite]" />
                  <span className="size-2 rounded-full bg-error" />
                </span>
              </motion.span>
            </TooltipTrigger>
            <TooltipContent side="right">Server unreachable. Reconnecting…</TooltipContent>
          </Tooltip>
        )}
      </AnimatePresence>

      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            aria-label="Toggle theme"
            onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
            // Sun amber in dark mode, moon indigo in light.
            style={{ '--h': theme === 'dark' ? 80 : 280 } as CSSProperties}
            className="rail-btn pressable grid size-10 place-items-center rounded-lg"
          >
            <motion.span
              key={theme}
              initial={{ opacity: 0, rotate: -60, scale: 0.8 }}
              animate={{ opacity: 1, rotate: 0, scale: 1 }}
              transition={{ duration: 0.25, ease: [0.23, 1, 0.32, 1] }}
              className="grid place-items-center"
            >
              <ThemeIcon className="rail-icon size-[20px]" />
            </motion.span>
          </button>
        </TooltipTrigger>
        <TooltipContent side="right">{theme === 'dark' ? 'Light mode' : 'Dark mode'}</TooltipContent>
      </Tooltip>
    </nav>
  )
}
