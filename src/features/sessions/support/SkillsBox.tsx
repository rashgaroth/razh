import IconSkill from '~icons/solar/magic-stick-bold-duotone'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import type { LoadedSkill } from './fromMessages'
import { Box } from './Box'
import { HUE } from './hue'

/**
 * Skills already in the session's context, so there is no need to ask for
 * them again. Each chip says who loaded it and how often.
 */
export function SkillsBox({ skills }: { skills: LoadedSkill[] }) {
  return (
    <Box icon={IconSkill} hue={HUE.skills} title="Skills" meta={`${skills.length} loaded`}>
      <ul className="flex flex-wrap gap-1.5 px-3 py-2.5">
        {skills.map((s) => (
          <li key={s.name}>
            <Tooltip>
              <TooltipTrigger asChild>
                <span
                  tabIndex={0}
                  className="squircle flex items-center gap-1 rounded-md bg-paper-2 px-1.5 py-0.5 font-mono text-2xs text-ink-2 outline-none focus-visible:ring-2 focus-visible:ring-ink/20"
                >
                  /{s.name}
                  {s.times > 1 && <span className="text-ink-3 tabular">×{s.times}</span>}
                </span>
              </TooltipTrigger>
              <TooltipContent side="bottom">
                {s.by === 'agent' ? 'Loaded by the agent' : 'You ran it'}
                {s.times > 1 ? `, ${s.times} times. Once is enough.` : '. Still in context.'}
              </TooltipContent>
            </Tooltip>
          </li>
        ))}
      </ul>
    </Box>
  )
}
