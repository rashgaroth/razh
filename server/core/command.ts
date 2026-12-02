/** Runs a command to completion; a non-zero exit throws with the last line of its stderr. */
export async function runCommand(cmd: string[], cwd: string) {
  const p = Bun.spawn(cmd, { cwd, stdout: 'pipe', stderr: 'pipe' })
  const [out, err, code] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text(), p.exited])
  if (code !== 0) throw new Error(err.trim().split('\n').pop() || `${cmd[0]} exited with ${code}`)
  return out
}
