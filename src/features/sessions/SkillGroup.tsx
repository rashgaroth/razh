import IconSkill from '~icons/solar/magic-stick-3-bold-duotone'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import type { Block } from '@/lib/types'
import { cn } from '@/lib/utils'

type ToolUse = Extract<Block, { type: 'tool_use' }>
type ToolResult = Extract<Block, { type: 'tool_result' }>

function SkillChip({ block, result }: { block: ToolUse; result?: ToolResult }) {
  const name = String(block.input.skill ?? 'skill')
  const args = typeof block.input.args === 'string' ? block.input.args.trim() : ''
  // Plugin skills read "plugin:skill"; the plugin part steps back.
  const [plugin, skill] = name.includes(':') ? [name.slice(0, name.lastIndexOf(':') + 1), name.slice(name.lastIndexOf(':') + 1)] : ['', name]
  const failed = result?.is_error ?? false
  const detail = failed ? result?.content : args

  const chip = (
    <span
      tabIndex={detail ? 0 : undefined}
      className={cn(
        'inline-flex items-baseline rounded-full bg-paper-2 px-2 py-0.5 font-mono text-2xs outline-none',
        detail && 'cursor-default transition-colors duration-150 hover:bg-paper-3 focus-visible:ring-1 focus-visible:ring-ink-3/50',
        failed && 'bg-error/10',
      )}
    >
      <span className="text-ink-3">/{plugin}</span>
      {/* A dotted underline marks a chip whose arguments show on hover. */}
      <span
        className={cn(
          'font-medium',
          failed ? 'text-error' : 'text-ink',
          detail && 'underline decoration-ink-3/50 decoration-dotted underline-offset-[3px]',
        )}
      >
        {skill}
      </span>
    </span>
  )
  if (!detail) return chip
  return (
    <Tooltip>
      <TooltipTrigger asChild>{chip}</TooltipTrigger>
      <TooltipContent side="top" className="max-w-80 whitespace-pre-wrap">
        {detail.length > 400 ? `${detail.slice(0, 400)}…` : detail}
      </TooltipContent>
    </Tooltip>
  )
}

/** One or more skills loaded in a row, drawn as a single line of named chips. */
export function SkillGroup({ blocks, results }: { blocks: ToolUse[]; results: Map<string, ToolResult> }) {
  return (
    <div className="my-1 flex flex-wrap items-center gap-1" role="group" aria-label={`Loaded ${blocks.length === 1 ? 'a skill' : `${blocks.length} skills`}`}>
      <span className="mr-0.5 inline-flex items-center gap-1 text-2xs text-ink-3">
        <IconSkill className="size-3.5" />
        {blocks.length === 1 ? 'Skill' : `${blocks.length} skills`}
      </span>
      {blocks.map((b) => (
        <SkillChip key={b.id} block={b} result={results.get(b.id)} />
      ))}
    </div>
  )
}
