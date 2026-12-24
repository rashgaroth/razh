import { AnimatePresence, motion } from 'motion/react'
import { use, useMemo, useState } from 'react'
import IconDown from '~icons/solar/alt-arrow-down-bold-duotone'
import type { Block, HistoryMessage } from '@/lib/types'
import { cn } from '@/lib/utils'
import { SkillGroup } from '../blocks/SkillGroup'
import { Markdown } from '../blocks/Markdown'
import { ToolGroup } from '../blocks/ToolGroup'
import { outputsIn } from '../media/outputs'
import { OutputStrip } from '../media/MediaCard'
import { SessionCwd } from '../media/shared'
import { QuestionRecord } from '../prompts/QuestionRecord'
import { agentError, syntheticError } from './agentError'
import { cliText } from './cliText'
import { isPlainTool, SYSTEM_NOTE } from './visible'
import { CompactSummary } from './CompactSummary'
import { DocumentChip, ImageChip, ImageChips, type ChatImage } from './ImageChips'

/**
 * How a conversation's messages draw, shared by the chat and an agent's tab:
 * which blocks show, how tool calls group, and each message's own drawing.
 */

const ease = [0.23, 1, 0.32, 1] as const

type ToolResult = Extract<Block, { type: 'tool_result' }>

type ToolUse = Extract<Block, { type: 'tool_use' }>
const isSkill = (b: Block) => b.type === 'tool_use' && b.name === 'Skill'

/**
 * A message's images, matched in order to the CLI's "[Image #N]" markers in its
 * text. Marked images draw where the marker is; the rest go in a row below.
 */
function imagesOf(content: Block[]) {
  const text = content.map((b) => (b.type === 'text' ? b.text : '')).join('\n')
  const marks = [...text.matchAll(/\[Image #(\d+)\]/g)].map((m) => m[1])
  const inline = new Map<string, ChatImage>()
  const rest: ChatImage[] = []
  content
    .filter((b): b is Extract<Block, { type: 'image' }> => b.type === 'image')
    .forEach((b, i) => {
      if (marks[i] && !inline.has(marks[i])) inline.set(marks[i], { id: b.id, url: b.url, name: `Image #${marks[i]}` })
      else rest.push({ id: b.id, url: b.url, name: `Image ${i + 1}` })
    })
  return { inline, rest }
}
function Thinking({ text }: { text: string }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="my-1 text-2xs text-ink-3">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="pressable inline-flex items-center gap-1 rounded-sm hover:text-ink"
      >
        Thinking
        <IconDown className={cn('size-3 transition-transform duration-200 ease-out', open && 'rotate-180')} />
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.p
            initial={{ opacity: 0, filter: 'blur(2px)' }}
            animate={{ opacity: 1, filter: 'blur(0px)' }}
            exit={{ opacity: 0, transition: { duration: 0.1 } }}
            transition={{ duration: 0.2, ease }}
            className="mt-1 whitespace-pre-wrap"
          >
            {text}
          </motion.p>
        )}
      </AnimatePresence>
    </div>
  )
}

/** Media the assistant names in this message, shown under its text. */
function MessageOutputs({ message }: { message: HistoryMessage }) {
  const cwd = use(SessionCwd)
  const outputs = useMemo(
    () => outputsIn(message.content.map((b) => (b.type === 'text' ? b.text : '')).join('\n'), cwd),
    [message.content, cwd],
  )
  return <OutputStrip outputs={outputs} />
}

/** One message of a conversation: a prompt bubble, CLI notes and commands, or the agent's text, thinking and tool rows. */
export function Message({ message, results, flash }: { message: HistoryMessage; results: Map<string, ToolResult>; /** Just jumped to: the bubble lights up briefly. */ flash?: boolean }) {
  const failure = syntheticError(message)
  // A past failure is history: one quiet line. The latest one is an ErrorCard below the list.
  if (failure)
    return (
      <p className="flex items-baseline justify-center gap-1.5 px-6 py-1 text-center text-2xs text-ink-3">
        <span className="size-1.5 shrink-0 translate-y-[-1px] rounded-full bg-error/70" aria-hidden />
        <span className="min-w-0 truncate">{agentError(failure).detail}</span>
      </p>
    )
  const mine = message.type === 'user'
  const only = message.content.length === 1 ? message.content[0] : undefined
  if (mine && only?.type === 'text') {
    if (SYSTEM_NOTE.test(only.text.trim())) return <p className="px-6 py-1 text-center text-2xs text-ink-3">{only.text.trim().slice(1, -1)}</p>
    if (/^This session is being continued from a previous conversation/.test(only.text))
      return (
        <div className="px-6 py-2">
          <CompactSummary text={only.text} />
        </div>
      )
    const cli = cliText(only.text)
    if (cli?.kind === 'note') return <p className="px-6 py-1 text-center text-2xs text-ink-3">{cli.text}</p>
    if (cli?.kind === 'command')
      return (
        <div className="flex justify-end px-6 pt-2 pb-0.5">
          <span className="inline-flex max-w-[72ch] items-baseline gap-1.5 rounded-md bg-paper-2 px-2 py-1 font-mono text-2xs">
            <span className="font-medium text-ink">{cli.name}</span>
            {cli.args && <span className="truncate text-ink-3">{cli.args}</span>}
          </span>
        </div>
      )
    if (cli?.kind === 'output')
      return (
        <div className="flex justify-end px-6 pb-2">
          <pre className={cn('max-h-48 max-w-[72ch] overflow-auto font-mono text-2xs whitespace-pre-wrap', cli.error ? 'text-error' : 'text-ink-3')}>
            {cli.text}
          </pre>
        </div>
      )
  }
  const toolsOnly = message.content.every((b) => b.type === 'tool_use')
  const images = imagesOf(message.content)
  return (
    <div className={cn('flex px-6', toolsOnly ? 'py-0' : 'py-2', mine && 'justify-end')}>
      <div
        className={cn(
          'min-w-0',
          mine ? 'max-w-[72ch] rounded-lg bg-paper-2 px-3 py-2 transition-colors duration-700 ease-out' : 'w-full max-w-[80ch]',
          mine && flash && 'bg-paper-3 duration-150',
        )}
      >
        {message.content.map((block, i) => {
          if (block.type === 'text' && block.text.trim())
            return mine ? (
              <Markdown
                key={i}
                text={block.text}
                human
                inlineImage={(n) => {
                  const image = images.inline.get(n)
                  return image && <ImageChip inline image={image} />
                }}
                className="md-bubble"
              />
            ) : (
              <Markdown key={i} text={block.text} />
            )
          if (block.type === 'thinking' && block.thinking) return <Thinking key={i} text={block.thinking} />
          if (block.type === 'tool_use' && block.name === 'Skill') {
            // A run of skills draws once, from its first block.
            if (i > 0 && isSkill(message.content[i - 1])) return null
            const run: ToolUse[] = []
            for (let j = i; j < message.content.length; j++) {
              const b = message.content[j]
              if (b.type !== 'tool_use' || b.name !== 'Skill') break
              run.push(b)
            }
            return <SkillGroup key={i} blocks={run} results={results} />
          }
          if (block.type === 'tool_use' && block.name === 'AskUserQuestion')
            return <QuestionRecord key={i} input={block.input} result={results.get(block.id)} agent="Claude" />
          if (isPlainTool(block)) {
            // A run of plain tool calls draws once, from its first block.
            if (i > 0 && isPlainTool(message.content[i - 1])) return null
            const run: ToolUse[] = []
            for (let j = i; j < message.content.length && isPlainTool(message.content[j]); j++) run.push(message.content[j] as ToolUse)
            return <ToolGroup key={i} blocks={run} results={results} />
          }
          if (block.type === 'image') {
            // Every image in the message draws once, as a row of chips, at the first one.
            if (message.content.findIndex((b) => b.type === 'image') !== i || images.rest.length === 0) return null
            return <ImageChips key={i} images={images.rest} />
          }
          if (block.type === 'document')
            return (
              <div key={i} className="pt-1.5 first:pt-0">
                <DocumentChip title={block.title} text={block.text} />
              </div>
            )
          return null
        })}
        {!mine && <MessageOutputs message={message} />}
      </div>
    </div>
  )
}
