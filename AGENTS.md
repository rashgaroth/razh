# AGENTS.md — RAZH

Guide for coding agents (Claude Code, Codex) working in this repository. Product context is in `PRODUCT.md`, the visual system in `DESIGN.md`, and how the app works in `README.md`. Read the relevant one before changing that area.

## Commands

| Command | Use |
| --- | --- |
| `bun run dev` | API on :4317 with reload, Vite on :4318 |
| `bun run typecheck` | `tsc -b` across app, server and tests |
| `bun test` | All tests |
| `bun run lint` | oxlint |

A change is done only when typecheck, tests and lint pass. Say so when one was not run.

## Server layout and layering

```
server/
  index.ts      boot only; no logic
  config.ts     values fixed for the process (host, ports, paths)
  app.ts        composition root: creates the shared services once
  events.ts     run-event fan-out and turn state
  http/         transport: handler, api, static, routes/, socket, validate, respond
  <domain>/     claude, codex, git, fs, tools, account, usage, schedule,
                workspace, agents, inbox, core
  dev.ts        dev runner
  __tests__/    tests, mirroring the folders above
```

Dependencies point inward only:

```
index.ts → http/ → app.ts / events.ts → <domain>/ → core/
```

- Domain modules never import from `http/`, `app.ts` or `events.ts`. They take what they need as arguments (for example `createRunner(publish)`).
- `app.ts` wires services and holds no HTTP code. `index.ts` only starts the server.
- Input from the browser is validated in `http/` (`validate.ts`, route modules, `socket.ts`) before it reaches a domain module.
- A new REST area is one module in `http/routes/` exporting a `Route` and added to `ROUTES` in `http/api.ts`. A route returns `undefined` for requests it does not own.
- A new domain gets its own folder under `server/`. Shared, domain-agnostic helpers go to `core/`; nothing else does.

## Writing code

Keep the code tidy. Every change should leave the file at least as clean as it was found.

- One responsibility per file. When a file grows a second concern, split it rather than append to it. Around 300 lines is the point to reconsider a file.
- Name files after what they hold (`repo.ts`, `pulls.ts`), not after a layer (`utils.ts`, `helpers.ts`).
- Prefer plain functions and `createX(...)` factories returning an object over classes. Classes are for error types.
- No speculative abstractions: no interface with one implementation, no config for a value that never changes, no wrapper that only forwards.
- Reuse before writing: search `server/core/`, `server/http/respond.ts`, `server/http/validate.ts`, `src/lib/`, `src/hooks/` and `src/components/` for an existing helper first.
- Every exported function, constant and type gets a short `/** */` comment saying what it is for. Inline comments explain why, not what.
- Each file opens with its imports, then a short `/** */` block describing the module when its purpose is not obvious from the name.
- Errors returned to the browser are JSON `{ error: string }` with a fitting status; throw plain `Error` with a readable message inside domain code.
- Style matches the existing code: TypeScript strict, no semicolons, single quotes, two-space indent, `import type` for types. Imports sorted by path.
- Remove dead code, unused exports and commented-out code in the change that makes them unused.

## Frontend layout and layering

```
src/
  main.tsx        entry: providers and the shell; no logic
  app/            the shell around every page: Shell, Rail, CommandPalette
  features/       one folder per product area: sessions, workspaces, schedules, analytics, tools, settings
  components/     shared components; shadcn/ui in components/ui/
  hooks/          shared React hooks
  lib/            app-wide infrastructure: api, ws, types, format, theme, utils
  styles/         globals.css (design tokens and motion)
  __tests__/      tests, mirroring the folders above
```

Dependencies point inward only:

```
main.tsx → app/ → features/ → components/, hooks/ → lib/
```

- `lib/`, `hooks/` and `components/` never import from `features/` or `app/`.
- A feature may use another feature's module only one way, never in a cycle. Today: `tools`, `settings` and `schedules` use `sessions`, `workspaces` uses `sessions` and `schedules` (its folder picker), and `sessions` uses `analytics`. Anything a second feature needs that is not tied to the owning feature moves to `components/`, `hooks/` or `lib/`.
- `lib/` holds infrastructure the whole app shares. Logic that belongs to one feature lives in that feature, next to the components that use it, never in `lib/`.
- A large feature is split into area folders (`sessions/list/`, `chat/`, `blocks/`, `prompts/`, `composer/`, `media/`, `support/`, `new/`). Each folder holds its components (`PascalCase.tsx`) and their logic (`camelCase.ts`) together; there is no per-feature `lib/` or `components/` folder. Hooks used across the feature sit at its root (`useLiveSession.ts`).
- A feature's state stores (zustand) live in the area folder that owns them (`composer/drafts.ts`), not in a global `stores/` folder.
- Imports inside one feature (or inside one shared folder) are relative; everything else uses the `@/` alias. Generated shadcn files in `components/ui/` keep the `@/` imports the CLI writes.
- Two files in one folder must not differ only in case or extension (`CodeChange.tsx` and `codeChange.ts`): macOS resolves both specifiers to the same file. Name the logic file after what it holds (`changes.ts`, `ansi.ts`).
- Server data goes through TanStack Query with `api()` from `lib/api.ts`; live events through `lib/ws.ts`. JSON calls never use `fetch` directly; raw bytes (media peaks) are the one exception.
- Add shadcn components with `bunx --bun shadcn@latest add <name> -y -o < /dev/null`.
- Follow the UI rules in `README.md` (Design) and `DESIGN.md`: no native controls, monochrome ink on warm paper, brief transform/opacity motion that honors reduced motion.

## Tests

- Tests live in `server/__tests__/` and `src/__tests__/`, mirroring the source path: `server/git/repo.ts` is tested by `server/__tests__/git/repo.test.ts`, `src/features/sessions/blocks/shell.ts` by `src/__tests__/features/sessions/blocks/shell.test.ts`. Never place a test next to its source.
- Frontend tests import their subject through the `@/` alias.
- Non-trivial logic (parsers, validation, anything touching files, git or money) gets a test. Tests use temp directories from `os.tmpdir()`, never the real `~/.claude` or `~/.codex`.
