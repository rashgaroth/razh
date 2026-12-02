import IconArtifact from '~icons/solar/documents-bold-duotone'
import IconOpen from '~icons/solar/square-top-down-bold-duotone'
import { Box } from './Box'
import { HUE } from './hue'

export type Artifact = { url: string; title: string }

/** Artifacts the session published; each row opens the artifact in a new tab. */
export function ArtifactsBox({ artifacts }: { artifacts: Artifact[] }) {
  return (
    <Box icon={IconArtifact} hue={HUE.artifacts} title="Artifacts" meta={artifacts.length}>
      <ul className="py-1">
        {artifacts.map((a) => (
          <li key={a.url}>
            <a
              href={a.url}
              target="_blank"
              rel="noreferrer"
              className="group flex items-center gap-2 px-3 py-1.5 transition-colors duration-150 hover:bg-paper-2"
            >
              <span className="min-w-0 flex-1">
                <span className="block truncate text-xs font-medium">{a.title}</span>
                <span className="block truncate font-mono text-2xs text-ink-3">{a.url.replace(/^https:\/\//, '')}</span>
              </span>
              <IconOpen className="size-3.5 shrink-0 text-ink-3 transition-colors duration-150 group-hover:text-link" aria-hidden />
              <span className="sr-only">(opens in a new tab)</span>
            </a>
          </li>
        ))}
      </ul>
    </Box>
  )
}
