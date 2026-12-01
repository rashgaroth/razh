import { useEffect, useSyncExternalStore } from 'react'

export type ThemePref = 'system' | 'light' | 'dark'

const KEY = 'razh:theme'
const media = window.matchMedia('(prefers-color-scheme: dark)')
const listeners = new Set<() => void>()

export function getPref(): ThemePref {
  return (localStorage.getItem(KEY) as ThemePref | null) ?? 'system'
}

function apply() {
  const pref = getPref()
  const dark = pref === 'dark' || (pref === 'system' && media.matches)
  document.documentElement.classList.toggle('dark', dark)
  listeners.forEach((l) => l())
}

media.addEventListener('change', apply)
apply()

export function setTheme(pref: ThemePref) {
  localStorage.setItem(KEY, pref)
  apply()
}

export function useResolvedTheme(): 'light' | 'dark' {
  const subscribe = (l: () => void) => (listeners.add(l), () => listeners.delete(l))
  const dark = useSyncExternalStore(subscribe, () => document.documentElement.classList.contains('dark'))
  useEffect(apply, [])
  return dark ? 'dark' : 'light'
}

/** The stored preference (system / light / dark), as opposed to the resolved theme. */
export function useThemePref(): ThemePref {
  const subscribe = (l: () => void) => (listeners.add(l), () => listeners.delete(l))
  return useSyncExternalStore(subscribe, getPref)
}
