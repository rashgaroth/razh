<img src="public/favicon.svg" width="76" alt="">

# RAZH

Claude Code and Codex in one window, on your own Mac.

![A workspace chat: you ask the lead agent for a fix, it reads the code, hands the work out and tells you what it needs from you](docs/screenshots/workspace-chat.png)

## Why this exists

I have been writing software long enough to stop putting up with tools that make me do the coordinating.

The Claude Code terminal is fine for one task in one folder. My days are not one task in one folder. A few products, a few repositories each, bug reports landing in WhatsApp groups, a review here, a migration there. Ten terminal tabs coordinate nothing. I was the coordinator, by hand, and not a good one.

The official Claude app did not fix that. It is another window with its own opinion of how I should work, and it does not know Codex exists, which I use every day as well. Two agents, three tools, and no single place that showed all of it.

So I built one. RAZH reads the same sessions the CLIs write, drives both agents from one chat view, and adds what I kept missing: workspaces with their own agents, an inbox that turns WhatsApp messages into tasks, git without leaving the chat, schedules, and a running bill.

I built it for me, for the way I work, on my Mac. If it fits how you work, use it. If it does not, that is fine; it is not going to turn into something else. Bug reports with steps to reproduce are welcome. Requests to make it a SaaS, a team product or a cross-platform app are not.

Not affiliated with Anthropic or OpenAI. It runs on your own Claude Code and Codex logins and only listens on `127.0.0.1`.

## What it does

### One list for every session

Every Claude Code and Codex session on the Mac, grouped by project, searchable, resumable. They are the same sessions the CLIs use: one started here resumes with `claude --resume <id>`, and the other way round. A session still open in a terminal stays read-only until you take it over.

![The session list with Claude and Codex sessions side by side, a Codex run open in the chat, and its code changes in the context panel](docs/screenshots/session-codex.png)

A chat view drives the session: tool approvals, plans and questions show up inline as cards, and a context panel beside it holds the to-dos left for you, background shells, the plan, loaded skills, thinking and the files changed. Claude and Codex models sit in the same picker, so starting either is the same move.

![The new session composer with Claude Code and Codex models in one menu](docs/screenshots/new-session.png)

### Workspaces: a product, its repositories, and a small team

A workspace is one product: up to three project folders (an API and a web app, say), the agents that work on them, their tasks and notes, and an inbox. Making one has Claude read the folders and write the workspace's `CLAUDE.md`, so every agent starts with the same picture.

An agent is a role, a prompt, a set of tools, the folders it may change, a model and a daily token budget. Talk to one and it acts as the lead: it reads the code, hands tasks to itself or the others, follows them, and reports back in plain sentences. Tool calls and logs stay out of that chat. Each task runs in its own git worktree on an `agent/…` branch, so two agents never fight over a checkout.

Agents do not get free rein. Every tool call goes through a policy first: they read the workspace folders and write only their own; branches, commits and pull requests go ahead; merges, pushes to anything but `agent/…`, deploys, `git config` and anything the policy cannot read wait for you as an approval card.

![A task run stopped on an approval card: git config needs your approval](docs/screenshots/agent-approval.png)

Tasks are grouped by what they need from you: ready to review, waiting on an approval, assigned to you, then what is open and what is done.

![The Tasks tab grouped into Needs you and Open, with a task reported twice marked ×2](docs/screenshots/workspace-tasks.png)

### Inbox: WhatsApp in, tasks out

Link WhatsApp once as a device of your own number ([Baileys](https://github.com/WhiskeySockets/Baileys), not the Business API) and pick the groups each workspace listens to. Messages arrive in batches; Sonnet turns each batch into agent tasks, notes, questions for you, or nothing. Two people reporting the same bug become one task with a count. "Thanks all" becomes nothing.

RAZH never sends a message. Messages are treated as untrusted: a task that came from the inbox waits for you to press Run unless you tell the workspace otherwise.

![The Inbox tab: the Baristas group's messages, each with the task or question it became](docs/screenshots/workspace-inbox.png)

### Git without leaving the chat

The context panel's Git tab works on the session's repository: switch branches, fetch, pull, push, pick the files to commit, read history with a lane graph, and follow GitHub Actions runs. **Write** has Claude or Codex draft the commit message from the checked files' diff.

![The Git tab with five changed files and a drafted commit message](docs/screenshots/git.png)

### Schedules

A schedule is a prompt that runs in a folder on a cron, each time in a new session: a morning test sweep, a weekly dependency check. Make one on the page or by asking Claude in any chat (`@Scheduler`); it asks what is still open and saves only after you confirm. Each run opens on the right, so you can keep talking about its result.

![A weekday schedule, its settings, and its last run's result](docs/screenshots/schedules.png)

### Analytics

Your own work first: time spent with RAZH in front of you, prompts sent and words written, per day and per project, so a long week is visible before it is felt. Prompts count from RAZH, from your phone over Remote Control, and from the terminal and desktop apps of Claude Code and Codex; focus time counts only in RAZH. Then what all of it would cost on the API, by day, model, project and session, for Claude and Codex together. Subscriptions bill differently; this is for knowing where the tokens went. One project filter narrows the whole page.

![The Usage page: daily spend, spend by model and project, and the most expensive sessions](docs/screenshots/analytics.png)

## How it works

```mermaid
flowchart LR
  UI[Browser UI] -->|HTTP + WebSocket| S[Bun server on 127.0.0.1]
  S --> CL[Claude Agent SDK]
  S --> CX[codex app-server]
  CL --> CF[(~/.claude)]
  CX --> XF[(~/.codex)]
  WA[WhatsApp groups] --> IN[Inbox triage]
  IN --> TK[Tasks]
  TK --> AG[Agents in git worktrees]
  AG --> CL
  S --> RZ[(~/.razh)]
```

One Bun process serves the app and the API. Claude runs through the Agent SDK, Codex through `codex app-server`; both use the logins you already have, and their transcripts stay where the CLIs keep them. RAZH's own state (workspaces, schedules, the usage index, the WhatsApp device keys) lives in `~/.razh`. Nothing leaves the Mac beyond the model calls the CLIs would make anyway, what the agents do under their policy (a push, a web fetch), and WhatsApp's own connection once you link it.

## Run it

Requirements: macOS, Bun 1.3+, Claude Code installed and logged in (`claude`), Google Chrome or another current browser. Codex (`codex`, logged in) is optional; without it the Codex parts stay empty.

```bash
bun install

# Development: API on :4317 with reload, Vite on :4318 proxying /api and /ws
bun run dev            # open http://127.0.0.1:4318

# Daily use: one process serving the built app
bun run build
bun run start          # open http://127.0.0.1:4317
```

Set `RAZH_PORT` to move the API port (the Vite dev port stays 4318).

| Script | What it does |
| --- | --- |
| `bun run dev` | API with `--watch` plus the Vite dev server |
| `bun run build` | Builds the frontend into `dist/` |
| `bun run start` | Serves `dist/` and the API from one Bun process |
| `bun run typecheck` | `tsc -b` across app, server and tests |
| `bun test` | Server and formatter tests |
| `bun run lint` | oxlint |

## Architecture

```
Browser (React 19, Vite build)
   │  HTTP + one WebSocket
Bun.serve  (server/)
   ├─ index.ts      boot only: Bun.serve on loopback, dev-runner IPC
   ├─ config.ts     host, ports, dist path
   ├─ app.ts        composition root: guard, runners, Codex app-server,
   │                usage indexes (no HTTP here)
   ├─ events.ts     run-event fan-out to socket subscribers, turn state
   ├─ http/         handler.ts (dispatch, error boundary), api.ts, static.ts,
   │                routes/ (one module per area: sessions, account, usage,
   │                files, git, tools, schedules), socket.ts (the live protocol),
   │                validate.ts and respond.ts
   ├─ claude/       runner.ts (one Agent SDK query() per open session; streams
   │                events, holds approvals, interrupts), sessions.ts (list,
   │                history, live-in-terminal detection), context.ts (background
   │                shells and artifacts from the raw transcript), cli.ts
   │                (binary, supported models and commands)
   ├─ codex/        `codex app-server` over JSON-RPC: rpc.ts (client), threads.ts
   │                (list, history, models), runner.ts (turns, approvals)
   ├─ git/          repo.ts (git CLI), actions.ts and pulls.ts (GitHub through
   │                gh), message.ts (commit and PR messages)
   ├─ fs/           browse.ts (folder picker, @path, pinned places), media.ts
   ├─ tools/        mcp.ts and skills.ts for the MCP & Skills page
   ├─ schedule/     store.ts (schedules.json), due.ts (cron in local time),
   │                scheduler.ts (30 s tick, runs and their results),
   │                tools.ts (the @Scheduler MCP server), notify.ts
   ├─ todos/        store.ts (todos.json), tools.ts (the @Todos MCP server)
   ├─ term/         pty.ts (each session's interactive shell on a native PTY)
   ├─ account/      limits.ts (plan usage, context sizes), login.ts
   ├─ core/         guard, ledger, images, trash and small shared helpers
   ├─ usage/        incremental index of Claude and Codex transcript usage into
   │                SQLite, priced at API list rates (usage/pricing.ts)
   ├─ dev.ts        dev runner: restarts the server on change, waits for idle
   └─ __tests__/    server tests, mirroring the folders above
```

### Schedules

A schedule is a prompt Claude runs in a folder on a cron, each time in a new session. Make one on the Schedules page (with nothing scheduled yet, the page is a single field) or by typing `@Scheduler` in any Claude chat: every Claude run here gets an in-process `scheduler` MCP server. Claude treats a new schedule as a short talk: it asks what is still open (what to do, when, where, how much it may do unattended), restates the schedule, and saves it only after you confirm, through the usual approval card. The page is a chat: pick a schedule and its latest run opens on the right, headed by when it runs, a picker for its other runs, Run now, and a settings button that slides the schedule's settings in from the left.

- Schedules fire only while RAZH runs. A tick every 30 s checks each one, so a restart or a sleeping Mac takes the same path: an occurrence missed by less than 6 hours runs once when RAZH is back (marked Late); older ones are dropped.
- A schedule whose last run is still going skips its turn instead of starting a second run.
- Runs stay on the Schedules page and out of the session list (until they drop off the newest 50, or their schedule is removed). A run's CLI stops as soon as its turn ends; typing into its chat resumes it.
- A run that ended since its chat was last open, or one waiting on an approval, puts a dot on Schedules in the rail, on its schedule and on the run.
- Runs the scheduler starts do not get the scheduler tools, so an unattended run cannot create or change schedules. They default to Bypass, since nobody is there to approve tools; a run that does ask waits and sends a macOS notification, as does every finished or failed run.
- Cron is read in the Mac's local time zone.

### Workspaces

A workspace groups up to three project folders of one product (Zeta: its web app and its mobile app) with the agents, tasks, notes and inbox that belong to it. Making one starts a background run (Sonnet, read-only tools) that reads the folders and writes the workspace's `CLAUDE.md` into `~/.razh/workspaces/<id>/`; Setup shows it, edits it, or writes it again. Changing the folders writes it again. When the workspace has no description yet, the first paragraph of that file becomes it.

The page opens on a grid of workspace cards: an icon (24 to pick from, each with its own hue, changed from the card's workspace header), the name, the description, the folders, and what is running and what needs you. A workspace opens on **Chat**: its agents on the left, each with what it is doing, and the picked agent's chat on the right, either its direct chat with you or one of its task runs. **Tasks**, **Notes**, **Inbox**, **Agents**, **Setup** and **Settings** are tabs beside it. On a narrow pane the agent list and the chat take turns. Deleting a workspace sits at the foot of Settings, behind a hold: its runs stop, every chat and task run of its agents (and any chat that ran in its folder) goes to the Trash, and its agents, tasks, notes, inbox, CLAUDE.md and worktrees are deleted. WhatsApp is unlinked too once no workspace listens to a group. The project folders and the agents' branches stay.

- **Tasks and notes.** A task belongs to you, to one of the workspace's agents, or to nobody. Tasks are grouped by what they need: Needs you (waiting on an approval, ready to review, or yours), With agents, Open, Failed or stopped, Done. A task an agent ran keeps its session; its chat opens on the right, where the agent's approval cards wait.
- **Direct chat.** You can talk to an agent outside any task (`POST /api/agents/:id/chat`). The chat is the team lead and reads like a messenger: your messages on the right, the agent's on the left, a line for each task update, and the images it shares; its tool calls, their output and its thinking are not shown. The chat changes nothing itself. It keeps only the agent's tools that look (Read, Grep, Glob, WebSearch, WebFetch) and gets the in-process `team` MCP server (`server/agents/team.ts`): `assign_task` hands work to any agent of the workspace, itself included, as a task that starts at once in the chat's current permission mode; `list_tasks`, `task_report` (status and the run's final reply) and `stop_task` follow it; `share_image` shows you an image from the workspace folders. When a task it handed out finishes, fails or waits for an approval, the chat gets an automatic `<team-update>` turn and reports in a few plain sentences; a stop by you, Kill all or a removal is not reported, and an agent turned off or over its budget stays quiet. Task runs keep the full session view. Its tokens count against the agent's budget. Any session an agent owns (its chat or a task run) resumes with the agent's options, so a reply typed into it stays under the policy. Every new session of the workspace's agents, a direct chat or a task run from the queue, starts in the permission mode set under Settings > Permissions (Ask unless changed; Bypass asks to be confirmed there, since it reaches unattended runs). A chat's composer can still change it, from the first message on. What the policy denies is denied in a `PreToolUse` hook, which runs in every mode, so Auto-edit and Bypass only stop the asking: in Bypass a merge, a push or a deploy goes ahead without a card, but folders and tools still hold. Plan runs as Ask, since an agent has no way out of it. RAZH records every session started for an agent, so an older chat or an earlier run of a task keeps the agent's reach too; once the agent is removed, its sessions can be read but not continued. An agent turned off or over its budget takes no new turn in any of its sessions. Kill all, deleting a workspace and removing an agent stop its chats as well as its task runs.
- **Agents.** An agent is a role, a prompt, a set of tools (Read, Grep, Glob, Edit, Write, Bash, WebSearch, WebFetch), the folders it may change, a model and a daily token budget. Its picture is one emoji or an uploaded photo (cropped square and sent as a 256 px WebP, kept in the workspace folder), picked from its avatar in the chat header or the agent editor. Presets: Fullstack, Code reviewer, Marketing. A run starts in the workspace folder (so it reads the workspace `CLAUDE.md`) with the workspace's folders added, no MCP servers (a direct chat gets only its team tools) and no claude.ai connectors, and at most 80 turns.
- **Policy.** Every tool call goes through `server/agents/policy.ts` before it runs. File tools may read the workspace's folders and write only the agent's own folders; relative paths resolve against the workspace folder. Bash commands are parsed (`server/agents/parse.ts`) and judged one simple command at a time against a list (`server/agents/shell.ts`): commands that only read, git, gh and the package tools in the forms listed there, and file changes inside the agent's own folders. Anything off the list asks, which covers interpreters running a file, `sh script`, `awk` calling `system`, `find -exec`, `git -c alias…`, `git config`, a command word built from a variable and syntax the parser does not follow. Package managers run the project's own scripts and tests and install its lockfile on their own; adding a named package, `create`/`init`, `-e` and a script named like deploy or release ask. curl sends only GET or HEAD with content-negotiation headers. These checks read the parsed words, so quoting a flag (`'--force'`) does not hide it. Branches, commits, pushes to `agent/…` branches and pull requests go ahead; merging, pushing any other branch, force pushes, deploys, publishing, `gh api` calls that change GitHub and `curl`/`wget` sending data ask; `sudo` is refused. The judgement tracks the folder through `cd` on the line, and a change on a line that never says where it happens (`cd <folder> && …`, `git -C <folder> …`, absolute paths) asks, since the shell keeps its folder between commands. Anything touching `.claude/` or a `CLAUDE.md` asks. An address with a query string or a long opaque part (Bash or WebFetch) asks; short data in an address path can still leave, so WebFetch is a tool to give only to agents that need it. A run by an agent never keeps an "always allow" rule, and a live run takes the agent's current tools and folders on every message, so narrowing them holds from its next turn. This is a text check, not isolation: a package script in a folder the agent may change can do anything once run.
- **Queue.** Agent runs wait in one queue across all workspaces, two at a time by default (one to four, set at the foot of the list). An agent over its daily budget (input, output and cache-write tokens since local midnight, booked per finished turn in a ledger, so running a task again or deleting it does not hand them back) is skipped until the next day. Kill all stops every agent run and pauses the queue until Resume. Each finished run's process is stopped at once. A restart marks runs that were in flight as failed.
- **Inbox.** Messages (text and up to four images each) come from a source behind one interface (`server/inbox/source.ts`): WhatsApp, or the simulated source (`POST /api/workspaces/:id/inbox`, for trying the pipeline without WhatsApp, and the tests). A pass waits a minute after the first new message (or 20 messages, or Sort now), merges identical texts, and asks Sonnet, without tools and with up to 8 images, to turn the batch into agent tasks, notes, questions for you or nothing. Reports of the same problem become one task with a report count, including reports of a task that is still open. Messages are untrusted: an inbox task given to an agent waits for Run unless the workspace turns on *Start agent tasks on their own* (Settings). The Inbox tab reads like a chat app: under **Messages**, the chats the inbox heard from on the left and the picked one's messages on the right, read only, each with the task or note it became (which opens it); under **Connections**, the WhatsApp link and a switch per group the workspace listens to.
- **WhatsApp.** Linked as a device of your own number with [Baileys](https://github.com/WhiskeySockets/Baileys) (not the Business API): Link WhatsApp shows a QR to scan from Settings, Linked devices. One link serves every workspace; each workspace picks the groups it listens to, and messages from any other chat are dropped without being stored. RAZH never sends a message. Once linked, the connection starts with the server; until then nothing connects.

### Terminal

The context panel's Terminal tab opens a real shell for the session: your login shell (`$SHELL -l`) on a PTY (Bun's native `terminal` spawn option), started in the session's folder and shown with xterm.js over the same WebSocket as the chat (`term-*` messages, behind the same token and origin check). Each session has one shell; leaving the tab or reloading the page detaches from it, and the last 256 KB of output is replayed on the way back. Inside it, Ctrl shortcuts belong to the shell; ⌘ shortcuts still reach the app.

- Shells end with the server. Under `bun run dev` every server restart (after a code change, once nothing is running) ends them; the tab offers Start again.
- Next to the shell, each command of Claude's worth watching has its own tab: a foreground command (tests, a build) while it runs, and a background one (a dev server) for as long as it runs and, once ended, until you close its tab.

### To-dos

Every Claude run here also gets an in-process `todos` MCP server (`@Todos`). Its instructions tell Claude that when work is finished and something is left only the user can do (test a result, open a page, find an image, supply a key), it adds one short line per action to the chat's to-do note, besides saying it in the reply. The note sits on top of the context panel's Session tab; the Session segment carries the count of open items, and the panel toggle in the chat header shows a dot while the panel is hidden. Ticking an item strikes it through; Claude can tick items too once you say they are done. **clear ticked** drops the ticked items, holding **clear all** empties the note, and `/reset` empties it with the chat (`/clear` carries it over to the new session). Codex runs do not get the tools.

### Shortcuts

| Keys | Does |
| --- | --- |
| ⌘K | Command palette (lists the shortcuts below too) |
| ⌘F | Find in the open session: plain, whole word (⌥W) or regex (⌥R), match case (⌥C); Enter / ⇧Enter step through matches |
| ⌘⇧F | Search sessions in the sidebar |
| ⌘S | Context panel, Session tab (opens the panel if hidden) |
| ⌘J | Context panel, Terminal tab: the session's shell, and Claude's commands with their live output |
| ⌘G | Context panel, Git tab |
| ⌘⇧S | Schedules |

Shortcuts are one table (`src/app/hotkeys.ts`) the shell and the palette both read. ⌘F falls back to the browser's find on pages without a chat.

### Codex

- Codex runs through `codex app-server` (experimental JSON-RPC over stdio). One shared app-server process lists threads, reads history and lists models; each running thread gets its own process.
- Codex holds an exclusive writer lock on a loaded thread, and only stopping its app-server releases it. A thread is therefore released 2 minutes after it goes idle, so `codex resume` works again. A thread open in the Codex TUI cannot be resumed here until it is closed there; the app says so.
- Permission modes map to Codex policies: Ask = `untrusted` + `workspace-write`, Auto-edit = `on-request` + `workspace-write`, Plan = `on-request` + `read-only` plus Codex's plan collaboration mode, Bypass = `never` + `danger-full-access`. Codex only asks the user questions (`request_user_input`) in plan mode.
- Codex costs are estimates at OpenAI API list prices (source and date in `usage/pricing.ts`) and are shown with `≈`. Models without a published price (for example `codex-auto-review`) show tokens only.

- New sessions take a reasoning effort per model (the levels each CLI reports; Default leaves it to the model). Resumed sessions keep their own.
- Questions an agent asks (Claude's `AskUserQuestion`, Codex's `request_user_input`) appear inline with their options and a free-text answer; Skip dismisses them.

- Sessions are the same ones the CLI uses. A session started here can be resumed with `claude --resume <id>`, and the other way round.
- A session that is still open in a terminal is shown read-only until you choose **Take over**, because two writers on one session drift apart.
- RAZH's own CLI processes never count as a terminal. `bun --watch` reloads in the same process, so a run started before a reload lives on untracked; it reads as running while it finishes its turn, is ended once idle (on start and on every session list), and is ended at once when you send to its session again, so the new run is the only writer.
- Analytics read `~/.claude/projects/**/*.jsonl`. The first index of a few GB takes seconds; after that only appended bytes are read. Costs are what the work would cost on the API, not what a subscription bills.
- Work stats come from two places. Prompts typed on the phone (`clientPlatform: ios`), in the terminal (`entrypoint: cli`) or in the Claude desktop app are read from transcripts, history included. Codex prompts typed in its terminal UI (`originator: codex-tui`) or its desktop app are read from rollouts the same way; `codex exec` runs and subagent threads are left out, as are `claude -p` runs. Prompts sent from RAZH are recorded as they reach the socket, since a transcript cannot tell them from schedules and agent tasks; those and focus time start on the day this was installed. Focus time counts while the tab is visible and its window is in front, and stops after 5 minutes without input unless a session is running or waiting.

## Security model

The server can drive agents that run shell commands, so an API request has to look like it came from this app in a browser:

- binds to `127.0.0.1` only, never a routable address;
- rejects any `Host` other than `127.0.0.1` / `localhost` on the app ports (DNS rebinding);
- rejects foreign `Origin` headers on API and WebSocket requests;
- requires an HttpOnly, `SameSite=Strict` token cookie, issued only to same-origin or top-level loads. The token lives in `~/.razh/token`, mode `0600`;
- refuses to be framed (`X-Frame-Options: DENY`).

### What this does and does not protect against

It protects against **other websites**. A page you visit cannot read the app, call its API, or frame it: the `Origin` check, `SameSite=Strict` and the `Host` check all have to pass, and they cannot from another site.

It does **not** protect against **other processes on the same machine**. Anything that can open a connection to the loopback port can ask for the page with a `Sec-Fetch-Site: none` header, be handed the token cookie, and then drive the API — which means starting a session that runs commands as your user. The token is a same-origin marker, not a local secret.

So: run this on a machine you are the only user of. Do not run it on a shared or multi-user host, and do not forward or tunnel its port.

The folder picker lists directory names only and never reads file contents. Media files are served only for an allowlist of image, audio, video and PDF extensions, judged after resolving symlinks, and SVGs are served with a `sandbox` CSP so they cannot run script on this origin.

### Context panel

The sessions view has a third column beside the chat. It stacks one box per kind of context, and a box with nothing to show is not drawn:

- **Shell**: background commands the agent started (`Bash` with `run_in_background`), their status and live output, plus the foreground command it is waiting on. Claude only; output files are read only from `/tmp/claude-*/…/tasks/*.output` paths named in the session's own transcript.
- **Plan**: Claude's latest plan, either the draft it is writing in plan mode (`~/.claude/plans/*.md`, rebuilt from its Write and Edit calls) or the one it sent for review, marked Drafting, Waiting for review, Approved or Sent back. A long plan is folded; "Show the whole plan" opens it in a dialog.
- **Skills**: skills already loaded into the session (by the agent's Skill tool or a slash command you ran), so you know not to ask again.
- **Artifacts**: claude.ai artifacts the session published, opening in a new tab. Read from the whole transcript, so artifacts from before a compaction still show.
- **Thinking**: the latest non-empty thinking and the model that wrote it.
- **Code changes**: the five most recent files edited, with line counts; a row opens its diffs, and "Show all" opens every file in a dialog.

`GET /api/sessions/:id/context` returns the shells and artifacts; the rest comes from the session's messages. Sessions open in a terminal reload when their transcript changes (checked with the 10 s session poll).

The panel's header switches between **Session** (the boxes above) and **Git**. The Git tab works on the repository holding the session's folder; when the folder is not a repository but holds some one level down (a folder of projects), a picker chooses among them. It shows the branch with a switcher (local, remote, or a new branch), one sync button that fetches, pulls, pushes or publishes depending on where the branch stands, the working tree changes, all checked by default, where the checked files are what the commit records (the index is untouched until Commit), and a commit form, and History: every branch's commits with a lane graph, each opening its diff. It runs the `git` CLI (`server/git/repo.ts`) and never prompts: a push that needs credentials the system keychain or SSH agent cannot supply fails with git's message. Reads skip optional locks so the 4 s status poll does not compete with an agent's own git commands. A Write button has Claude (Haiku) or Codex draft the summary and description from the checked files' diff (`server/git/message.ts`), with no tools and none of the user's settings. An Actions view lists the branch's GitHub Actions runs, their jobs and the end of failed steps' logs, with Re-run, Cancel and Open on GitHub; it needs the GitHub CLI (`gh`) logged in, and RAZH keeps no token of its own (`server/git/actions.ts`). Routes: `GET /api/git/repos|status|branches|log|diff|runs|run|run/log`, `POST /api/git/action`, `POST /api/git/message`, `POST /api/git/run/action`.

### Context window and plan usage

- **Context window**: a ring in the chat header shows how full the session's context is. For Claude it is the latest main-chain reply's tokens (or the size after a compaction) against the model's window, which the SDK reports once per model. For Codex it is the last `token_count` event of the rollout against `model_context_window`.
- **Plan usage**: rings at the foot of the rail show the 5-hour and weekly limits for Claude Code and Codex. Hover for the percentages and reset times.
  - Claude's numbers come from the Agent SDK's `/usage` data. The SDK marks that call experimental, so if it changes, Claude's ring shows "usage unavailable" instead of breaking.
  - Codex's numbers come from `account/rateLimits/read`.
  - Neither spends tokens. `GET /api/limits` caches both for 90 s.

## Data

| Path | Contents |
| --- | --- |
| `~/.claude/projects` | Claude Code transcripts (read; appended to when you send) |
| `~/.codex/sessions` | Codex rollouts (read through `codex app-server` and for usage) |
| `~/.razh/usage.db` | Usage index, rebuilt from transcripts if deleted; also the only copy of focus time and prompts sent from RAZH |
| `~/.razh/pinned.json` | Pinned folders |
| `~/.razh/schedules.json` | Schedules and their last 50 runs each |
| `~/.razh/todos.json` | Each chat's to-do note |
| `~/.razh/folder-tags.json` | Color tags on project folders |
| `~/.razh/workspace.db` | Workspaces, agents, tasks, notes, inbox messages, queue settings (SQLite) |
| `~/.razh/workspaces/<id>/` | Each workspace's CLAUDE.md, the folder its agents start in, and their git worktrees |
| `~/.razh/inbox/` | Images from inbox messages (the newest 500 messages are kept) |
| `~/.razh/whatsapp/` | The linked WhatsApp device's keys; Unlink deletes them |
| `~/.razh/token` | Local access token |

## Project layout

```
server/                 Bun API, WebSocket and indexer, by domain (see above)
src/main.tsx            Entry: providers and the shell
src/app/                Shell, rail, command palette, usage rings
src/features/sessions/  Everything about one session, by area:
  list/                 session list, row menu, new-session menu
  new/                  new-session page: folder, model and mode pickers
  chat/                 chat view, title, errors, working indicator
  blocks/               message content: markdown, tool groups, code changes,
                        terminal output
  prompts/              approval, plan and question cards
  composer/             composer, permission menu, tokens, drafts
  media/                images, video, audio and PDF output
  support/              context panel boxes; git/ holds its Git tab
src/features/workspaces/ Workspaces page: list/ (card grid, agent queue), detail/
                        (header and tabs), chat/ (agents beside their chat),
                        tasks/ (tasks and notes), agents/, inbox/ (WhatsApp)
src/features/schedules/ Schedules page
src/features/analytics/ Analytics page (work, spend) and per-session cost
src/features/tools/     MCP & Skills page
src/features/settings/  Settings
src/components/         Shared components and shadcn/ui in ui/
src/hooks/              Shared React hooks
src/lib/                App-wide infrastructure: API client, socket, types,
                        formatting, theme
src/__tests__/          Frontend tests, mirroring src/
src/styles/globals.css  Design tokens and motion
```

Add shadcn components with `bunx --bun shadcn@latest add <name> -y -o < /dev/null` (the redirect keeps the CLI from waiting on a prompt). Components import `cn` from `@/lib/utils`.

## Design

Product context is in `PRODUCT.md`, the visual system in `DESIGN.md`. Rules that matter most when changing UI:

- No native controls: no `<select>`, date or time inputs, checkboxes, `<details>`, `alert`/`confirm`, or `title` tooltips. Use the Radix-based components.
- Monochrome ink on warm paper; state colors only for session status.
- Every state change animates briefly (transform and opacity only), except keyboard-triggered actions such as the command palette, which are instant. Reduced motion is honored.
