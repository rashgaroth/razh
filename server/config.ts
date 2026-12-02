import { join } from 'node:path'

/** Values fixed for the life of the process. */

/** Loopback only: RAZH drives local agents and must never be reachable from the network. */
export const HOST = '127.0.0.1'
export const PORT = Number(process.env.RAZH_PORT ?? 4317)
/** The Vite dev server; the guard accepts its origin as well. */
export const VITE_PORT = 4318
/** The built web app that `bun run build` writes. */
export const DIST = join(import.meta.dir, '..', 'dist')
