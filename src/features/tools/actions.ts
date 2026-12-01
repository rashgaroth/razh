import { useMutation, useQueryClient } from '@tanstack/react-query'
import { api } from '@/lib/api'

export const actionButton =
  'squircle pressable inline-flex h-8 items-center gap-1.5 rounded-md bg-paper-2 px-3 text-xs font-medium transition-colors duration-150 hover:bg-paper-3 disabled:pointer-events-none disabled:opacity-50'

/** Server errors arrive as "502 message"; the page shows the message. */
export const errorText = (err: Error | null) => err?.message.replace(/^\d{3}\s+/, '')

const post = (path: string, body: unknown) => api(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })

/** Uninstalls a plugin; its skills and servers both change, so both lists reload. */
export function useUninstallPlugin(cwd?: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (name: string) => post('/api/plugins/uninstall', { name, cwd }),
    onSuccess: () => Promise.all([queryClient.invalidateQueries({ queryKey: ['mcp'] }), queryClient.invalidateQueries({ queryKey: ['skills'] })]),
  })
}

export function useRemoveSkill() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (path: string) => post('/api/skills/remove', { path }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['skills'] }),
  })
}

export type PluginImpact = { skills: number; servers: number }

/** "its 4 skills and 1 server", for the uninstall note. */
export function impactText({ skills, servers }: PluginImpact) {
  const parts = [skills && `${skills} ${skills === 1 ? 'skill' : 'skills'}`, servers && `${servers} ${servers === 1 ? 'server' : 'servers'}`].filter(Boolean)
  return parts.length ? `its ${parts.join(' and ')}` : 'everything it brings'
}
