import { code } from '@streamdown/code'
import { createContext, memo, use, useMemo, type ReactNode } from 'react'
import remarkBreaks from 'remark-breaks'
import { defaultRemarkPlugins, Streamdown, type Components } from 'streamdown'
import { ExternalLink } from '@/components/ExternalLink'
import { toOutput } from '../media/outputs'
import { cn } from '@/lib/utils'
import { InlineMedia } from '../media/InlineMedia'
import { useMermaidConfig, useMermaidPlugin } from './mermaid'
import { SessionCwd } from '../media/shared'

const plugins = { code }

/** Web links get the Visit / Copy hover card; anything else (anchors, mailto) stays a plain link. */
function Link({ href, children }: { href?: string; children?: ReactNode }) {
  return href && /^https?:\/\//.test(href) ? <ExternalLink href={href}>{children}</ExternalLink> : <a href={href}>{children}</a>
}

/** The CLI writes "[Image #N]" where an image was pasted; it becomes a link the `a` override swaps out. */
const IMAGE_MARK = /\[Image #(\d+)\](?!\()/g
const IMAGE_HREF = /^#razh-image-(\d+)$/

// Passed through context so the `a` override keeps one identity; a new component
// per render would remount every chip and close its open image.
const InlineImage = createContext<((n: string) => ReactNode | undefined) | undefined>(undefined)

/** Local media rewritten by `localMedia` is served by the app; this reads the path back. */
const FILE_URL = /^\/api\/files\?path=([^&]+)/
const servedPath = (url?: string) => {
  const m = url?.match(FILE_URL)
  return m ? decodeURIComponent(m[1]) : undefined
}

function Anchor({ href, children }: { href?: string; children?: ReactNode }) {
  const inlineImage = use(InlineImage)
  const n = inlineImage && href?.match(IMAGE_HREF)?.[1]
  if (n) return inlineImage(n) ?? `[Image #${n}]`
  // A link to a local media file opens it from the app, in a new tab.
  if (servedPath(href))
    return (
      <a href={href} target="_blank" rel="noreferrer">
        {children}
      </a>
    )
  return <Link href={href}>{children}</Link>
}

/** `![alt](path)`: images the agent drew in Markdown, local or remote, in the same card as Output. */
function Picture({ src, alt }: { src?: unknown; alt?: string }) {
  const url = typeof src === 'string' ? src : undefined
  const output = url && toOutput(servedPath(url) ?? url)
  if (!output || output.kind !== 'image') return url ? <img src={url} alt={alt ?? ''} className="max-w-full rounded-lg" /> : null
  return <InlineMedia output={output} />
}

const components: Components = {
  a: ({ href, children }) => <Anchor href={href}>{children}</Anchor>,
  img: ({ src, alt }) => <Picture src={src} alt={alt} />,
}

type UrlNode = { type: string; url?: string; children?: UrlNode[] }

/**
 * Points local media in images and links at the app's file route, resolving
 * relative paths against the session folder. The sanitizer drops relative and
 * `~` URLs, so this runs before it.
 */
function localMedia(cwd?: string) {
  return () => (tree: UrlNode) => {
    const walk = (node: UrlNode) => {
      if ((node.type === 'image' || node.type === 'link') && node.url) {
        const output = toOutput(node.url, cwd)
        if (output && !output.remote) node.url = `/api/files?path=${encodeURIComponent(output.path)}`
      }
      node.children?.forEach(walk)
    }
    walk(tree)
  }
}
// The hover card shows the full URL before a click, so Streamdown's confirm-before-open modal is off.
const linkSafety = { enabled: false }

type MdNode = { type: string; value?: string; children?: MdNode[] }

/**
 * People type `<Composer>` or paste HTML as text, not markup. Turning raw HTML
 * nodes into text keeps it visible instead of letting the sanitizer drop it.
 */
function htmlAsText() {
  const walk = (node: MdNode) => {
    if (node.type === 'html') node.type = 'text'
    node.children?.forEach(walk)
  }
  return walk
}

/**
 * Text written by a person: single line breaks are kept (chat habits, not
 * markdown's), and HTML shows as typed.
 */
const humanRemarkPlugins = [...Object.values(defaultRemarkPlugins), remarkBreaks, htmlAsText]

/**
 * Markdown for assistant prose and, with `human`, for text a person wrote.
 * `streaming` keeps half-finished markdown from flashing raw syntax.
 */
export const Markdown = memo(function Markdown({
  text,
  streaming = false,
  human = false,
  inlineImage,
  className,
}: {
  text: string
  streaming?: boolean
  human?: boolean
  /** Renders the image for an "[Image #N]" marker in place; undefined keeps the marker as text. */
  inlineImage?: (n: string) => ReactNode | undefined
  className?: string
}) {
  const cwd = use(SessionCwd)
  const remarkPlugins = useMemo(
    () => [...(human ? humanRemarkPlugins : Object.values(defaultRemarkPlugins)), localMedia(cwd)],
    [human, cwd],
  )
  // A ```mermaid block renders as a diagram; until Mermaid has loaded it shows as code.
  const mermaid = useMermaidPlugin(text.includes('```mermaid'))
  const mermaidConfig = useMermaidConfig()
  const withMermaid = useMemo(() => (mermaid ? { ...plugins, mermaid } : plugins), [mermaid])
  return (
    <InlineImage value={inlineImage}>
      <Streamdown
        plugins={withMermaid}
        mermaid={mermaidConfig}
        mode={streaming ? 'streaming' : 'static'}
        isAnimating={streaming}
        shikiTheme={['vitesse-light', 'vitesse-dark']}
        components={components}
        linkSafety={linkSafety}
        remarkPlugins={remarkPlugins}
        className={cn('md text-sm leading-relaxed break-words', className)}
      >
        {inlineImage ? text.replace(IMAGE_MARK, '[Image #$1](#razh-image-$1)') : text}
      </Streamdown>
    </InlineImage>
  )
})
