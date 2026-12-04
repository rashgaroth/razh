import { useEffect, useLayoutEffect, useRef } from 'react'

/**
 * App commands that hotkeys and the command palette trigger and a view
 * carries out, without either knowing the other: the shell runs one, the
 * mounted view that handles it reacts. A command run while no view handles it
 * (the page is still switching) waits for the first one that mounts.
 */

export type AppCommand = 'context-session' | 'context-git' | 'context-terminal' | 'find-in-session' | 'search-sessions'

const handlers = new Map<AppCommand, Set<() => void>>()
const waiting = new Set<AppCommand>()

/** Runs a command now, or as soon as a view that handles it mounts. */
export function runCommand(command: AppCommand) {
  const set = handlers.get(command)
  if (set?.size) set.forEach((h) => h())
  else waiting.add(command)
}

/** Handles a command while the calling component is mounted. */
export function useCommand(command: AppCommand, handler: () => void) {
  const latest = useRef(handler)
  useLayoutEffect(() => {
    latest.current = handler
  })
  useEffect(() => {
    const run = () => latest.current()
    let set = handlers.get(command)
    if (!set) handlers.set(command, (set = new Set()))
    set.add(run)
    if (waiting.delete(command)) run()
    return () => void set.delete(run)
  }, [command])
}
