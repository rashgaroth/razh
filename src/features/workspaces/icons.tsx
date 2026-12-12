import type { ComponentType } from 'react'
import IconBell from '~icons/solar/bell-bold-duotone'
import IconBolt from '~icons/solar/bolt-bold-duotone'
import IconBook from '~icons/solar/book-2-bold-duotone'
import IconBox from '~icons/solar/box-bold-duotone'
import IconCalendar from '~icons/solar/calendar-bold-duotone'
import IconCamera from '~icons/solar/camera-bold-duotone'
import IconCart from '~icons/solar/cart-large-2-bold-duotone'
import IconCase from '~icons/solar/case-bold-duotone'
import IconChart from '~icons/solar/chart-2-bold-duotone'
import IconChat from '~icons/solar/chat-round-dots-bold-duotone'
import IconCode from '~icons/solar/code-bold-duotone'
import IconCup from '~icons/solar/cup-hot-bold-duotone'
import IconGamepad from '~icons/solar/gamepad-bold-duotone'
import IconGlobe from '~icons/solar/global-bold-duotone'
import IconHeart from '~icons/solar/heart-bold-duotone'
import IconHome from '~icons/solar/home-2-bold-duotone'
import IconLayers from '~icons/solar/layers-bold-duotone'
import IconLeaf from '~icons/solar/leaf-bold-duotone'
import IconMusic from '~icons/solar/music-note-2-bold-duotone'
import IconPalette from '~icons/solar/pallete-2-bold-duotone'
import IconPhone from '~icons/solar/smartphone-bold-duotone'
import IconRocket from '~icons/solar/rocket-2-bold-duotone'
import IconShield from '~icons/solar/shield-check-bold-duotone'
import IconWallet from '~icons/solar/wallet-bold-duotone'

/** One icon a workspace can wear: its glyph, the OKLCH hue of its tile, and a name for screen readers. */
export type WorkspaceIcon = { Icon: ComponentType<{ className?: string }>; hue: number; label: string }

/**
 * The icons a workspace card can wear, keyed as the server stores them. Each
 * brings its own hue (the empty-state tile recipe), so cards read apart at a
 * glance while their text stays ink.
 */
export const ICONS: Record<string, WorkspaceIcon> = {
  layers: { Icon: IconLayers, hue: 20, label: 'Layers' },
  rocket: { Icon: IconRocket, hue: 40, label: 'Rocket' },
  heart: { Icon: IconHeart, hue: 10, label: 'Heart' },
  cart: { Icon: IconCart, hue: 60, label: 'Cart' },
  wallet: { Icon: IconWallet, hue: 85, label: 'Wallet' },
  chart: { Icon: IconChart, hue: 185, label: 'Chart' },
  code: { Icon: IconCode, hue: 245, label: 'Code' },
  phone: { Icon: IconPhone, hue: 265, label: 'Phone' },
  globe: { Icon: IconGlobe, hue: 225, label: 'Globe' },
  chat: { Icon: IconChat, hue: 205, label: 'Chat' },
  palette: { Icon: IconPalette, hue: 305, label: 'Palette' },
  camera: { Icon: IconCamera, hue: 330, label: 'Camera' },
  music: { Icon: IconMusic, hue: 290, label: 'Music' },
  book: { Icon: IconBook, hue: 50, label: 'Book' },
  case: { Icon: IconCase, hue: 70, label: 'Briefcase' },
  calendar: { Icon: IconCalendar, hue: 25, label: 'Calendar' },
  leaf: { Icon: IconLeaf, hue: 140, label: 'Leaf' },
  home: { Icon: IconHome, hue: 155, label: 'Home' },
  cup: { Icon: IconCup, hue: 55, label: 'Cup' },
  gamepad: { Icon: IconGamepad, hue: 280, label: 'Gamepad' },
  shield: { Icon: IconShield, hue: 165, label: 'Shield' },
  bolt: { Icon: IconBolt, hue: 95, label: 'Bolt' },
  bell: { Icon: IconBell, hue: 75, label: 'Bell' },
  box: { Icon: IconBox, hue: 35, label: 'Box' },
}

/** The icon for a stored key; an unknown key (an icon removed from the set) falls back to Layers. */
export const iconOf = (key: string): WorkspaceIcon => ICONS[key] ?? ICONS.layers!
