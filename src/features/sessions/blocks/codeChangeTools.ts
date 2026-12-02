/** Tools whose calls render as diffs. Kept apart from codeChange.ts so the diff library loads only when one appears. */
const EDIT_TOOLS = new Set(['Edit', 'MultiEdit', 'Write'])

export const isCodeChangeTool = (name: string) => EDIT_TOOLS.has(name)
