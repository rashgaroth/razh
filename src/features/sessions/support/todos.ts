import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect } from 'react'
import { api } from '@/lib/api'
import { listenApp } from '@/lib/ws'

/** A chat's to-do note: what Claude left for the user to do, and the calls that tick or remove items. */

/** One thing the user has to do themselves. */
export type Todo = { id: string; text: string; done: boolean; createdAt: number; doneAt?: number }

const key = (sessionId?: string) => ['todos', sessionId]

/** The note of one session, refetched whenever the server says it changed (Claude added or ticked an item). */
export function useTodos(sessionId?: string) {
  const queryClient = useQueryClient()
  useEffect(
    () => listenApp((e) => void (e.type === 'todos' && e.sessionId === sessionId && queryClient.invalidateQueries({ queryKey: key(sessionId) }))),
    [queryClient, sessionId],
  )
  return useQuery({ queryKey: key(sessionId), queryFn: () => api<Todo[]>(`/api/todos/${sessionId}`), enabled: !!sessionId })
}

/** Ticks, removes and clears items, applied to the cache at once so every press answers before the server does. */
export function useTodoActions(sessionId: string) {
  const queryClient = useQueryClient()
  const change = (apply: (list: Todo[]) => Todo[]) => {
    void queryClient.cancelQueries({ queryKey: key(sessionId) })
    queryClient.setQueryData<Todo[]>(key(sessionId), (list) => list && apply(list))
  }
  const settle = { onSettled: () => queryClient.invalidateQueries({ queryKey: key(sessionId) }) }
  const call = (path: string, method: string, body?: unknown) =>
    api(`/api/todos/${sessionId}${path}`, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) })

  const toggle = useMutation({
    mutationFn: ({ id, done }: { id: string; done: boolean }) => call(`/${id}`, 'PATCH', { done }),
    onMutate: ({ id, done }) => change((list) => list.map((t) => (t.id === id ? { ...t, done } : t))),
    ...settle,
  })
  const remove = useMutation({
    mutationFn: (id: string) => call(`/${id}`, 'DELETE'),
    onMutate: (id) => change((list) => list.filter((t) => t.id !== id)),
    ...settle,
  })
  const clearAll = useMutation({
    mutationFn: () => call('?all', 'DELETE'),
    onMutate: () => change(() => []),
    ...settle,
  })
  const clearDone = useMutation({
    mutationFn: () => call('', 'DELETE'),
    onMutate: () => change((list) => list.filter((t) => !t.done)),
    ...settle,
  })
  return {
    toggle: (id: string, done: boolean) => toggle.mutate({ id, done }),
    remove: (id: string) => remove.mutate(id),
    clearDone: () => clearDone.mutate(),
    clearAll: () => clearAll.mutate(),
  }
}
