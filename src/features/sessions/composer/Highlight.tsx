import type { Segment } from '@/lib/composerTokens'
import { cn } from '@/lib/utils'

/**
 * Draws one segment of the backdrop behind the composer's transparent
 * textarea. Every style here keeps each glyph's width (color, background,
 * text-stroke, synthetic oblique, line-through), or the caret would drift
 * away from the text it sits in.
 */
const chip = 'rounded-[4px] box-decoration-clone'

/** Emphasis keeps its marker characters, faded, the way WhatsApp shows them. */
function Wrapped({ text, className }: { text: string; className: string }) {
  return (
    <>
      <span className="text-ink-3">{text[0]}</span>
      <span className={className}>{text.slice(1, -1)}</span>
      <span className="text-ink-3">{text[text.length - 1]}</span>
    </>
  )
}

export function Highlight({ segment: s }: { segment: Segment }) {
  switch (s.kind) {
    case undefined:
      return s.text
    case 'image':
      return (
        <span className={cn(chip, 'rounded-[5px] bg-paper shadow-[0_0_0_2px_var(--paper),0_0_0_3px_var(--hairline)]')}>
          <Wrapped text={s.text} className="" />
        </span>
      )
    case 'bold':
      // Paint-only emboldening: a font-weight change would widen the glyphs.
      return <Wrapped text={s.text} className="[-webkit-text-stroke:0.45px_currentColor]" />
    case 'italic':
      // No italic face is loaded, so this is a synthetic slant with the same advances.
      return <Wrapped text={s.text} className="italic" />
    case 'strike':
      return <Wrapped text={s.text} className="text-ink-2 line-through decoration-ink-2" />
    case 'code':
      return (
        <span className={cn(chip, 'bg-paper-3 shadow-[0_0_0_2px_var(--paper-3)]')}>
          <Wrapped text={s.text} className="" />
        </span>
      )
    case 'list':
      return <span className="text-ink-3">{s.text}</span>
    case 'command':
      return <span className={cn(chip, 'bg-paper-3 shadow-[0_0_0_2px_var(--paper-3)]')}>{s.text}</span>
    case 'plan':
      return (
        <span className={cn(chip, 'bg-plan/12 text-plan shadow-[0_0_0_2px_color-mix(in_oklch,var(--plan)_12%,transparent)]')}>{s.text}</span>
      )
    case 'mention':
      return <span className="text-ink-2 underline decoration-ink-3/50 underline-offset-2">{s.text}</span>
  }
}
