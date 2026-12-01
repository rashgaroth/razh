---
name: razh
description: Pebble instrument. A calm, tactile, monochrome tool for driving Claude Code sessions.
colors:
  paper: "oklch(0.985 0.004 70)"
  paper-2: "oklch(0.962 0.005 70)"
  paper-3: "oklch(0.93 0.006 70)"
  hairline: "oklch(0.89 0.006 70)"
  ink: "oklch(0.2 0.006 70)"
  ink-2: "oklch(0.4 0.008 70)"
  ink-3: "oklch(0.53 0.008 70)"
  running: "oklch(0.6 0.12 155)"
  waiting: "oklch(0.68 0.13 72)"
  error: "oklch(0.58 0.16 27)"
  plan: "oklch(0.56 0.2 25)"
typography:
  family: Poppins (UI), Geist Mono (paths, code, commands)
  scale: 10.5 / 11.5 / 12.5 (base) / 14 / 17.5 / 22 px
  weights: 400, 500, 600
rounded:
  sm: 6px
  md: 10px
  lg: 14px
  xl: 20px
---

# Design

Tokens live in `src/styles/globals.css`. This file explains how to use them.

## Visual theme

**Pebble instrument.** The app should feel like a well-made physical object: soft squircle surfaces, weight from tone, every press answering. Monochrome by default; the only chromatic values are session states.

Both themes are first-class and use their own steps from the same warm-tinted neutral ramp (hue 70, chroma at most 0.008). The theme follows macOS unless set in Settings.

## Color

- **Surfaces**: `paper` is the content surface, `paper-2` the rail, inputs and quiet fills, `paper-3` hover and tracks. Separation comes from these tone steps and 1px `hairline` borders, never from shadows.
- **Ink**: `ink` for primary text and filled controls, `ink-2` for secondary text, `ink-3` for labels and metadata (AA at the 12.5px base on `paper` and `paper-2`).
- **Selection is ink inversion**: the active rail item, list row, segment or column item is a filled `ink` pill with `paper` text. It moves between items with a shared-layout spring.
- **Icon tabs** (the session filter): icon-only segments keep their own color, so the selected one sits on a `paper` pill with a `hairline` ring (`paper-3` in dark) instead of ink. Unselected icons sit at 70% opacity. Colors: `ink` for All, `--brand-claude` terracotta, `--brand-codex` indigo, `running` green for Active, `--pin` rose for Pinned; the pin hue also marks pinned rows. The name lives in a tooltip and the accessible label.
- **Provider marks** (`ProviderIcon`): always in their brand color (`claude` terracotta, `codex` indigo), in rows, the chat header, the model picker and analytics. On an inverted ink pill (the active row) they take `*-on-ink`, the other theme's shade, so the mark keeps its contrast.
- **Session menu icons**: Pin and Unpin in `--pin` rose, Archive and Unarchive in `--archive` blue, Delete in `error` red. Labels stay in ink.
- **State colors** (`running`, `waiting`, `error`) appear only on status dots, the approval card border and badges, always with a text label. The one exception: `running` green marks the options a user picked in an answered question, on fill, ring and check icon only, with text kept in ink. Never as decoration, never as a series color.
- **Plan** (`--plan`): red, only while plan mode is on or `/plan` is typed. The composer gets a red ring and glow, the main sheet an inner red edge (`.plan-glow`, `.plan-frame`, opacity-only), and a "Plan" label sits in the composer so the state is never color alone.
- **Link** (`--link`): blue, the one interactive hue, on http(s) links in both user and assistant messages. Hovering a link opens a small card with the host and path, Visit and Copy.
- **Diffs** (`@pierre/diffs`, Vitesse themes): file edits render like a pull request, unified or split, with the library's green and red fills on a paper surface. The `+N −M` counts use `--diff-add-fg` / `--diff-del-fg`, darker than the fills so small text stays AA.
- **Terminal well** (`--term-*`): Bash output renders in a dark well in both themes with a muted 16-color ANSI palette. Those colors live only inside the well.
- Charts are a single `ink` series. Per-model detail lives in tooltips, not in extra hues.

## Typography

Poppins at a small base (12.5px), chosen for comfort at small sizes. Hierarchy comes from size and weight, not color. Monospace only for things the user would type or copy: paths, commands, code, tool inputs. Numbers in tables and charts are tabular.

## Shape and layout

- Surfaces use `corner-shape: squircle` with the radius scale above; nothing is a sharp rectangle.
- The main area is a framed `paper` sheet inside the `paper-2` app background, with resizable, collapsible panes.
- Cards are avoided. Lists are rows; groups are separated by small uppercase labels and space.
- Prose is capped near 80ch; settings and new-session pages use a centered column.

## Components

- **Meter rings** (`src/components/Rings.tsx`, `src/lib/meter.ts`): context window in the chat header, plan usage at the foot of the rail (per provider, outer ring 5 hours, inner ring the week). Tone by fill: `--meter-ok` blue below 50%, `waiting` amber from 50%, `error` red from 80%. Numbers and reset times live in a hover card; the ring itself only signals.
- **Context panel** (`src/features/sessions/support/`): the right column of the sessions view, a stack of boxes (`squircle rounded-lg border-hairline bg-paper`, header with icon, title and quiet count). A box renders only when it has data; with none, a single `ink-3` line explains what will appear. Rows inside boxes open in place, one at a time, with the same height ease as tool groups. Collapsible from the chat header; its size persists with the layout.
- **Chat header**: title and meta on the left; on the right only state and readouts. The status chip, then one `paper-2` readout capsule (context ring and percent, a hairline, the cost; each half its own hover card or popover, hidden while neither has data), then the context panel toggle. No controls that change how Claude behaves live here.
- **Permission menu** (`src/features/sessions/ModeMenu.tsx`): in the composer of Claude sessions, right after Attach (Codex fixes its policy at thread start), because the mode decides what happens to the message being written. It replaces the old Plan chip: one icon-only control, sized like Attach, shows Ask, Auto-edit, Bypass or Plan (on, or typed as `/plan`); the name lives in a tooltip and the accessible label, and the icon swaps with a short scale and blur. Calm modes sit quiet like the other composer tools; Plan tints it `--plan`, Bypass `error` with a ring. While Bypass is on, the composer box alone wears a red edge and glow (`.plan-glow::before` on `[data-bypass]`, opacity-only, crossfading with Plan's `::after`; never the sheet or the row).
  - *Mode switch* (`composer/ModeSweep.tsx`): when the mode really changes (not a typed `/plan`), two comets in the new mode's color leave the mode button, run the composer's edge in opposite directions and meet by Send, then fade: an SVG path of the box's outline, `stroke-dashoffset` driven by WAAPI, 720ms `--ease-in-out`, a sharp head over a blurred glow. Over a ring of its own color the head leans toward `ink`. Off under reduced motion. It plays a few times a day at most, so it may take longer than UI motion usually does. It opens upward into a Radix radio menu: Ask (`running` green shield), Auto-edit (`--mode-edit` violet pen), Bypass (`error` red triangle), each with its one-line hint. The mode's icon leads the row and the picked one carries a check at the end, not a radio dot. Picking Bypass asks first, inside the menu (no modal): the list cross-fades to "Turn on Bypass?" with a red Turn on item (focused) and Cancel. The CLI only takes Bypass when launched with it, so turning it on ends the session's idle run and the next message resumes it in Bypass; during a turn the item is disabled ("Finish or stop this turn first"). Plan stays on `/plan`. The CLI holds one mode at a time, so plan replaces Bypass; the server remembers the mode from before plan (`afterPlan`) and approving the plan puts it back. Plan mode asks for every tool, so while planning on the way back to Bypass the server allows tools itself, except file edits, the plan approval and questions. While plan mode is on, the trigger shows the map icon in `--plan`, its tooltip reads "Plan, then Bypass", and the list picks the mode to return to (Bypass confirmed as usual), with "Leave plan mode now" below a hairline. A typed `/plan` reads "This message plans first, then:" over the normal list.
- **MCP & Skills** (`src/features/tools/`, `server/tools.ts`, rail hue 95): two resizable panes like Sessions. The left pane holds a context picker ("Showing All projects", a project, or a session running here; Popover + Command, opens without animation), a `Segmented` [MCP servers N | Skills N], search (`/` focuses it, ↓ enters the list, ↑/↓ move the ink selection pill), then rows under small uppercase group labels. MCP groups: This project (or Home folder) · User · claude.ai · Plugins · Managed · Codex, healthy first. An MCP row has a status dot (connected `running`, connecting `waiting` breathing, needs sign-in hollow `waiting` ring, failed `error`, disabled hollow `hairline`, Codex configured muted `ink-3`), the name without its plugin or claude.ai prefix, where it points, and its tool count. Skill groups: This project · User · Plugin · name · Codex. The right pane cross-fades (150 ms) to the picked item:
  - *Server*: name, a status chip in words, scope and version; actions inline (Re-connect with its icon spinning inside the button, Disable/Enable in the picked project, Hold to remove via `HoldButton`), and one `ink-3` line wherever an action is unavailable (no project picked, claude.ai, Codex). A server configured in more than one place (user, local entries in `~/.claude.json`, project `.mcp.json` files) also offers Hold to remove everywhere, with a line naming each place and warning that a `.mcp.json` change reaches everyone who clones the repo. A plugin server offers Hold to uninstall the plugin, saying how many skills and servers leave with it. Then Error, Connection (URL, command, secret names as `KEY •••` chips) and Tools (mono name, read-only/destructive tags) boxes.
  - *Skill*: `/name` in mono, source, path with Reveal, description, a `paper-2` block for arguments, allowed tools and whether it is a slash command, then the SKILL.md body through `Markdown`. Below the header sits one destructive action with a line saying what it does: Hold to remove moves a real folder to the Trash (never deleted outright; a project skill notes the change shows in git), Hold to remove link drops only the symlink so a shared copy in `~/.agents/skills` stays for other agents, and a plugin skill offers Hold to uninstall the plugin instead.
  - *Data*: Claude's servers come from a probe session in the folder (or the session's live run), settled up to ~5 s and polled while any server is still connecting. Secrets are masked at the server: env and header values never leave it, and args and URLs lose header values, `Bearer` tokens, secret-named flags, URL credentials and token-shaped strings. SKILL.md files are readable, and removable, only from the last scan's list, and only as a direct child of a `skills` folder.
- **Status dot** (`StatusDot` in `SessionList.tsx`, also in the chat header): only work in progress breathes. Filled `running` green and breathing: a run here, or a terminal session whose transcript changed in the last 30 s (judged against the list's fetch time). A still, hollow `running` ring: open in a terminal but idle at its prompt. Amber breathing: waiting for the user. Red: failed. A muted `ink-3` dot: a run here, idle. `hairline`: nothing holds it. Every lit state carries a tooltip and an accessible label ("Working in a terminal", "Open in a terminal, idle", ...).
- **Session row signals** (`SessionList.tsx`, `src/lib/unread.ts`): what a session needs from the user, never by color alone.
  - *Question*: a solid amber question icon and "Asks you" in ink ahead of the branch and time. A tool approval reads "Needs approval" with a shield icon. Fed by `asking` and `runStatus` on `/api/sessions`.
  - *Unread*: a `--unread` blue dot at the row's end and a semibold title. Read state lives in this browser: everything older than the first visit counts as read, new activity on a session not in view turns it unread, and opening it (with the window in view) reads it. The row menu has Mark as read / Mark as unread. A collapsed project shows the same dot when anything inside asks, waits or is unread.
  - *Plan*: the row gets a red inner ring and soft glow (`.plan-row`, opacity-only, on `[data-plan-row]` so it never trips the sheet's `.plan-frame`), and a "Plan" label in `--plan` (paper on the active pill).
- **Rail**: icon-only, Solar Bold Duotone, labels as ink tooltips sliding out to the right. Items are reorderable by drag. Each item owns an OKLCH hue (Sessions 245 blue, New 40 terracotta, Analytics 185 teal, Settings 305 violet; the theme toggle is sun amber or moon indigo). Resting icons are a soft shade of it and hover deepens it. The active item is the exception to ink-inversion selection: its pill is a tint of its own hue with a 1px inner ring, and as the pill springs to a new item its tint morphs from the previous hue (`.rail-pill`, `@starting-style` from `--h-from`), so the move reads as one object.
- **Segmented** (`src/components/Segmented.tsx`): every exclusive choice (mode, range, theme). Arrow keys move the choice.
- **Menus and pickers**: Radix-based (dropdown, popover, command). No native `<select>`, date or time inputs, checkboxes, `<details>`, `alert`/`confirm`, or `title` tooltips anywhere.
- **Approval card**: inline at the end of the conversation, amber hairline border, Allow focused by default.
- **Plan card** (`PlanCard.tsx`): Claude's ExitPlanMode. A `--plan` hairline border with the map icon, the plan rendered as markdown (its headings stepped down to section size), and a footer that sticks to the bottom of the chat while a long plan scrolls past. The focused primary reads "Approve & bypass" (red triangle) when plan mode returns to Bypass, "Approve plan" otherwise, with a quiet line saying what working will look like. "Keep planning…" swaps the footer for an optional note and sends the plan back.
- **Media output** (`src/features/sessions/media/`, `src/lib/outputs.ts`): images, video, audio and PDFs the agent names by path (or writes) show under its message and in the context panel's **Output** box, served by `/api/files` (media types only, judged by the real path; SVG sandboxed). No native controls anywhere:
  - *Image*: its own ratio on a `paper-2` tile, fades in from a 2px blur, opens full size in a centered viewer.
  - *Video*: a dark well (`--term-*`), a big ink-on-light play button at rest, then a bar over an eased scrim (play, time, scrubber, mute, full screen) that hides when the pointer rests. Focused: Space/K, arrows 5 s, M, F.
  - *Audio*: a compact card with an ink play button and the song's real waveform (decoded once, flat bars over 25 MB); the played part is an ink copy revealed with `clip-path`, and the waveform seeks.
  - *PDF*: a card that opens the file in a new tab.
  - One video or song plays at a time. A file that is gone shows a quiet "Not at <path> anymore" card. Seek bars are `role="slider"` with arrow keys.
- **Composer**: one shape shared by the New session page and the chat, morphing between them. In the chat it holds, left to right: Attach (file in this folder as `@path`, or upload an image or PDF), the text, Send, and session actions (Compact, Clear; opens on hover). Pasted or dropped images and PDFs show as chips above the text. Typing `/` lists commands and skills, `@` lists files in the session folder; the list opens and moves instantly (keyboard-driven), its active row is an ink pill, Tab adds another and Enter picks. Known `/skill`, `@path` and `/plan` tokens are highlighted in place through a backdrop behind a transparent textarea, so highlights use color and background only, never weight or spacing.

## Motion

- Easing: `--ease-out` `cubic-bezier(0.23, 1, 0.32, 1)` for UI, springs (bounce at most 0.15) for selection pills and drags. No elastic or bouncy entrances.
- Durations: 100 to 250ms for UI; exits faster than entrances.
- Only `transform`, `opacity` and `filter` animate. Entrances start from `scale(0.95+)` with opacity, never from zero size. Popovers grow from their trigger.
- **Keyboard actions are instant**: the command palette opens and closes without animation.
- Looping motion is reserved for live state: the breathing ring on running or waiting sessions, the working dots, the offline indicator.
- `prefers-reduced-motion`: Motion runs with `reducedMotion="user"` and CSS loops stop; fades remain.
