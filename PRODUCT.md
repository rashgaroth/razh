# Product

## Register

product

## Users

One kind of user: a developer who keeps a dozen or more Claude Code and Codex sessions alive across several repositories at once, on one machine, often in long evening sessions in a dim room. The job: see every session at a glance, jump into the right one instantly, start a new one in the right folder without hunting for paths, approve or steer agent work, and know what all of it costs.

## Product Purpose

A local web app that replaces juggling Claude Code sessions in terminal tabs. It lists every session across projects, opens any of them as a readable, searchable conversation, drives them (send, approve, interrupt) through the Claude Agent SDK, and shows token and cost analytics. Success: no more scrolling terminal history to find things, and opening the app feels faster than switching terminal tabs.

## Brand Personality

Calm, tactile, quick. It should feel like a well-made physical instrument: every press answers, every surface has weight, nothing waits on choreography. Motion is everywhere but brief. Copy is dry, short and literal.

Feel references (not to copy): Raycast for speed and keyboard-first density, Arc for a sidebar that feels alive and rounded and playful in small moments, Linear for precision and restraint.

## Anti-references

- Native browser controls of any kind: `<select>`, native date/time pickers, native checkboxes, radios, range sliders.
- Generic AI-dashboard look: purple gradients, glass cards, hero metric tiles, identical card grids.
- Terminal cosplay: green-on-black, fake scanlines, everything in monospace.
- Default shadcn look left untouched.
- Modals as the first answer for anything.

## Design Principles

1. **Faster than the terminal.** Any action that is done many times a day must be instant and reachable by keyboard. If the web app is slower than a Warp tab switch, it failed.
2. **Every press answers.** Every pressable thing gives immediate tactile feedback, and every state change is visible in motion, briefly.
3. **Find, never scroll.** Long histories are navigated by search, outline and jump, not by scrolling.
4. **Agent actions are explicit.** Anything that lets an agent touch files or run commands is shown plainly, inline, with the decision in the user's hands.
5. **Quiet surface, loud state.** The interface stays monochrome and calm; only session state (running, waiting, failed) is allowed to draw the eye.

## Accessibility & Inclusion

WCAG 2.2 AA. Text contrast holds AA even at small sizes (the base size is small by preference). Visible keyboard focus everywhere. `prefers-reduced-motion` keeps fades and removes movement. Status is never conveyed by color alone.
