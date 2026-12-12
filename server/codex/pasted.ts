import type { Attachment } from '../claude/runner'

/**
 * Codex has no document input, so a long paste rides in the prompt as a
 * tagged block ahead of the message. These two keep the writing and the
 * reading of that tag in one place.
 */

const TAG = /^<pasted_text name="([^"]*)">\n([\s\S]*?)\n<\/pasted_text>(?:\n\n)?/

/** A long paste as prompt text: the pasted text inside a tag that carries its name. */
export const pastedBlock = (a: Attachment) => `<pasted_text name="${a.name.replace(/"/g, "'")}">\n${a.data}\n</pasted_text>`

/**
 * Splits the pasted blocks off the front of a sent prompt, so history shows
 * them as chips again. A paste that itself holds a closing tag line ends early.
 */
export function splitPasted(prompt: string) {
  // ponytail: first closing tag wins; escape the body if pasting text that holds this tag ever matters.
  const pasted: { title: string; text: string }[] = []
  let rest = prompt
  for (let m = rest.match(TAG); m; m = rest.match(TAG)) {
    pasted.push({ title: m[1], text: m[2] })
    rest = rest.slice(m[0].length)
  }
  return { pasted, rest }
}
