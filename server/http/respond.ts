/** Response helpers shared by every route. */

export const json = (data: unknown, status = 200) => Response.json(data, { status })

/** A plain-text error, read as the message by the MCP & Skills page. */
export const text = (body: string, status: number) => new Response(body, { status })

/** The request's JSON body, or null when it is missing or malformed. */
export const body = <T = Record<string, unknown>>(req: Request) => req.json().catch(() => null) as Promise<T | null>

export const errorMessage = (err: unknown) => (err instanceof Error ? err.message : String(err))

/** A route module: a response for the requests it owns, undefined for the rest. */
export type Route = (req: Request, url: URL) => Promise<Response | undefined>
