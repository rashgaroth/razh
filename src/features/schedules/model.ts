import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect } from 'react'
import { api } from '@/lib/api'
import type { PermissionMode } from '@/lib/ws'
import { listenApp } from '@/lib/ws'

/** Schedules as the server keeps them, plus the calls that change them. */

export type RunState = 'running' | 'waiting' | 'done' | 'error' | 'skipped'

export type Run = { sessionId?: string; firedAt: number; status: RunState; late?: boolean; endedAt?: number; costUsd?: number; summary?: string }

export type Schedule = {
  id: string
  name: string
  prompt: string
  cron: string
  cwd: string
  model?: string
  effort?: string
  permissionMode: PermissionMode
  enabled: boolean
  createdAt: number
  createdFrom?: string
  /** Newest first. */
  runs: Run[]
  /** The next three fire times; empty while paused. */
  next: number[]
}

/** The fields the detail pane edits. */
export type SchedulePatch = Partial<Pick<Schedule, 'name' | 'prompt' | 'cron' | 'cwd' | 'permissionMode' | 'enabled'>> & {
  model?: string | null
  effort?: string | null
}

const json = (method: string, body?: unknown) => ({ method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) })

/** Every schedule, refetched whenever the server says the list changed (a run moved on, Claude made one). */
export function useSchedules() {
  const queryClient = useQueryClient()
  useEffect(() => listenApp((e) => void (e.type === 'schedules' && queryClient.invalidateQueries({ queryKey: ['schedules'] }))), [queryClient])
  // Next-run times count down on screen; a minute is fine-grained enough.
  return useQuery({ queryKey: ['schedules'], queryFn: () => api<Schedule[]>('/api/schedules'), refetchInterval: 60_000 })
}

export function useUpdateSchedule() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: SchedulePatch }) => api<Schedule>(`/api/schedules/${id}`, json('PATCH', patch)),
    onSuccess: (s) => queryClient.setQueryData<Schedule[]>(['schedules'], (list) => list?.map((x) => (x.id === s.id ? s : x))),
  })
}

export function useRemoveSchedule() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => api(`/api/schedules/${id}`, json('DELETE')),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['schedules'] }),
  })
}

export function useRunSchedule() {
  return useMutation({ mutationFn: (id: string) => api<{ sessionId: string | null }>(`/api/schedules/${id}/run`, json('POST')) })
}

/** How a run's state reads, always in words; `tone` picks the glyph color. */
export const RUN_STATE: Record<RunState, { label: string; tone: 'running' | 'waiting' | 'error' | 'quiet' | 'done' }> = {
  running: { label: 'Running', tone: 'running' },
  waiting: { label: 'Needs approval', tone: 'waiting' },
  done: { label: 'Done', tone: 'done' },
  error: { label: 'Failed', tone: 'error' },
  skipped: { label: 'Skipped', tone: 'quiet' },
}
