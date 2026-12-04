import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '@/lib/api'

/** Finder-style color tags on project folders: the colors, their classes, and the calls that read and set them. */

export type TagColor = 'red' | 'orange' | 'yellow' | 'green' | 'blue' | 'purple' | 'gray'

/** In Finder's order. Class names are written out whole so Tailwind finds them. */
/** `dot` the mark, `edge` and `wash` the chat header, `group` the faint wash behind a project's rows in the list. */
export const TAGS: { color: TagColor; label: string; dot: string; edge: string; wash: string; group: string }[] = [
  { color: 'red', label: 'Red', dot: 'bg-tag-red', edge: 'border-tag-red/60', wash: 'bg-tag-red/8', group: 'bg-tag-red/5' },
  { color: 'orange', label: 'Orange', dot: 'bg-tag-orange', edge: 'border-tag-orange/60', wash: 'bg-tag-orange/8', group: 'bg-tag-orange/5' },
  { color: 'yellow', label: 'Yellow', dot: 'bg-tag-yellow', edge: 'border-tag-yellow/70', wash: 'bg-tag-yellow/10', group: 'bg-tag-yellow/7' },
  { color: 'green', label: 'Green', dot: 'bg-tag-green', edge: 'border-tag-green/60', wash: 'bg-tag-green/8', group: 'bg-tag-green/5' },
  { color: 'blue', label: 'Blue', dot: 'bg-tag-blue', edge: 'border-tag-blue/60', wash: 'bg-tag-blue/8', group: 'bg-tag-blue/5' },
  { color: 'purple', label: 'Purple', dot: 'bg-tag-purple', edge: 'border-tag-purple/60', wash: 'bg-tag-purple/8', group: 'bg-tag-purple/5' },
  { color: 'gray', label: 'Gray', dot: 'bg-tag-gray', edge: 'border-tag-gray/60', wash: 'bg-tag-gray/8', group: 'bg-tag-gray/5' },
]

export const tagOf = (color?: TagColor) => TAGS.find((t) => t.color === color)

type Tags = Record<string, TagColor>

/** Every tagged folder, and a setter that shows the new color at once. */
export function useFolderTags() {
  const queryClient = useQueryClient()
  const tags = useQuery({ queryKey: ['folder-tags'], queryFn: () => api<Tags>('/api/fs/tags'), staleTime: 60_000 })
  const set = useMutation({
    mutationFn: ({ path, color }: { path: string; color: TagColor | null }) =>
      api<Tags>('/api/fs/tags', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ path, color }) }),
    onMutate: ({ path, color }) => {
      queryClient.setQueryData<Tags>(['folder-tags'], (old = {}) => {
        const next = { ...old }
        if (color) next[path] = color
        else delete next[path]
        return next
      })
    },
    onSettled: (data) => (data ? queryClient.setQueryData(['folder-tags'], data) : queryClient.invalidateQueries({ queryKey: ['folder-tags'] })),
  })
  return {
    colorOf: (path?: string) => (path ? tags.data?.[path] : undefined),
    setColor: (path: string, color: TagColor | null) => set.mutate({ path, color }),
  }
}
