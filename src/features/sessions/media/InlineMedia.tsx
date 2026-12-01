import type { Output } from '@/lib/outputs'
import { ImageCard } from './ImageCard'
import { useFileInfo } from './shared'

/** An image card that can sit inside a paragraph: spans only, even while loading or missing. */
export function InlineMedia({ output }: { output: Output }) {
  const info = useFileInfo(output)
  if (info.data && !info.data.exists)
    return <span className="text-2xs text-ink-3">{output.name} is not at {output.path} anymore</span>
  if (!output.remote && !info.data) return <span className="squircle inline-block h-48 w-72 rounded-lg bg-paper-2 align-top" />
  return <ImageCard output={output} info={output.remote ? undefined : info.data} />
}
