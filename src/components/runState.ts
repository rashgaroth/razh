/** Each run state's word and dot color, for something that runs (a command, an agent). */
export const RUN_STATE = {
  running: { label: 'Running', dot: 'bg-running' },
  completed: { label: 'Done', dot: 'bg-ink-3' },
  failed: { label: 'Failed', dot: 'bg-error' },
  stopped: { label: 'Stopped', dot: 'bg-ink-3' },
} as const
