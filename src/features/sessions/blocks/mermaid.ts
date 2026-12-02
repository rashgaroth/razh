import { useEffect, useState } from 'react'
import type { MermaidConfig } from '@streamdown/mermaid'
import { useResolvedTheme } from '@/lib/theme'

type Plugin = (typeof import('@streamdown/mermaid'))['mermaid']

// Mermaid is large, so it loads the first time a message holds a diagram, not with the chat.
let plugin: Plugin | undefined
let loading: Promise<void> | undefined

/** The Mermaid plugin once loaded, when `needed`; re-renders the caller when it arrives. */
export function useMermaidPlugin(needed: boolean) {
  const [, loaded] = useState(0)
  useEffect(() => {
    if (!needed || plugin) return
    loading ??= import('@streamdown/mermaid').then((m) => void (plugin = m.mermaid))
    let live = true
    void loading.then(() => live && loaded((n) => n + 1))
    return () => void (live = false)
  }, [needed])
  return needed ? plugin : undefined
}

/**
 * The app's warm neutral ramp in hex (Mermaid cannot read OKLCH): nodes on a
 * paper-2 fill with a soft edge, ink labels, ink-3 lines, Poppins like the UI.
 */
const PALETTE = {
  light: { paper: '#fcfaf7', fill: '#f5f2ef', edge: '#d0ccc8', ink: '#181613', line: '#6f6b67', hair: '#dddad6' },
  dark: { paper: '#12100f', fill: '#191715', edge: '#3a3734', ink: '#f2f0ed', line: '#95918d', hair: '#2d2b28' },
}

export function useMermaidConfig(): { config: MermaidConfig } {
  const c = PALETTE[useResolvedTheme()]
  return {
    config: {
      theme: 'base',
      fontFamily: 'Poppins, ui-sans-serif, system-ui, sans-serif',
      themeVariables: {
        fontSize: '13px',
        background: c.paper,
        primaryColor: c.fill,
        primaryBorderColor: c.edge,
        primaryTextColor: c.ink,
        secondaryColor: c.fill,
        tertiaryColor: c.paper,
        lineColor: c.line,
        textColor: c.ink,
        edgeLabelBackground: c.paper,
        clusterBkg: c.paper,
        clusterBorder: c.hair,
      },
      flowchart: { curve: 'basis', padding: 12 },
    },
  }
}
