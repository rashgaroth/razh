import type { CSSProperties } from 'react'

/** Each box's icon hue (OKLCH), so boxes read apart at a glance. Text stays ink. */
export const HUE = {
  shell: 180,
  plan: 50,
  skills: 305,
  output: 225,
  artifacts: 265,
  thinking: 85,
  changes: 145,
} as const

export const hueStyle = (hue: number) => ({ '--h': hue }) as CSSProperties
