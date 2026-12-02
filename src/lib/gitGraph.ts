/**
 * Lanes for a commit graph drawn one row per commit, newest first (topo order).
 * Each row is split at its dot: `top` lines run from the row's top edge to the
 * dot's height, `bottom` lines from there to the bottom edge. A lane keeps its
 * column until it ends, so passing lanes are straight verticals.
 * `hot` marks HEAD's first-parent line, which is drawn stronger than the rest.
 */

export type GraphLine = { from: number; to: number; hot: boolean }
export type GraphRow = { col: number; hot: boolean; width: number; top: GraphLine[]; bottom: GraphLine[] }

type Node = { sha: string; parents: string[] }

/** HEAD and its first parents, as far as the list goes. */
export function firstParentChain(commits: Node[], head: string) {
  const bySha = new Map(commits.map((c) => [c.sha, c]))
  const chain = new Set<string>()
  for (let c = bySha.get(head); c && !chain.has(c.sha); c = bySha.get(c.parents[0])) chain.add(c.sha)
  return chain
}

export function layoutGraph(commits: Node[], head = ''): GraphRow[] {
  const chain = firstParentChain(commits, head)
  // The commit each column waits for next, and whether that column is HEAD's line.
  const lanes: (string | null)[] = []
  const hot: boolean[] = []
  const free = () => {
    const i = lanes.indexOf(null)
    return i === -1 ? lanes.length : i
  }

  return commits.map((c) => {
    const isHot = chain.has(c.sha)
    let col = lanes.indexOf(c.sha)
    const tip = col === -1
    if (tip) {
      // A branch tip nobody below has pointed at yet.
      col = free()
      lanes[col] = c.sha
      hot[col] = isHot
    }

    const top: GraphLine[] = []
    const bottom: GraphLine[] = []
    for (let i = 0; i < lanes.length; i++) {
      if (lanes[i] === null) continue
      if (lanes[i] === c.sha) {
        // Lanes waiting for this commit end at its dot (merges in from the top).
        if (i !== col || !tip) top.push({ from: i, to: col, hot: hot[i] })
        if (i !== col) lanes[i] = null
      } else {
        top.push({ from: i, to: i, hot: hot[i] })
        bottom.push({ from: i, to: i, hot: hot[i] })
      }
    }
    const [first, ...rest] = c.parents
    lanes[col] = first ?? null
    hot[col] = isHot && first !== undefined && chain.has(first)
    if (first !== undefined) bottom.push({ from: col, to: col, hot: hot[col] })
    for (const p of rest) {
      let k = lanes.indexOf(p)
      if (k === -1) {
        k = free()
        lanes[k] = p
        hot[k] = false
      }
      bottom.push({ from: col, to: k, hot: false })
    }
    while (lanes.length && lanes[lanes.length - 1] === null) {
      lanes.pop()
      hot.pop()
    }

    const width = Math.max(col, ...top.map((l) => Math.max(l.from, l.to)), ...bottom.map((l) => Math.max(l.from, l.to))) + 1
    return { col, hot: isHot, width, top, bottom }
  })
}
