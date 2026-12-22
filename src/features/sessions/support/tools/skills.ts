/** A command from `/api/commands`; built-in ones are Claude Code's own, the rest are skills. */
export type Command = { name: string; description?: string; builtin?: boolean }

/** A skill as the tab lists it: the CLI's "(user)" or "(project)" tail becomes where it comes from. */
export function skillOf(c: Command): { name: string; description?: string; from?: string } {
  const tail = /\s*\((user|project)\)\s*$/.exec(c.description ?? '')
  if (!tail) return { name: c.name, description: c.description }
  return { name: c.name, description: c.description!.slice(0, tail.index) || undefined, from: tail[1] }
}
