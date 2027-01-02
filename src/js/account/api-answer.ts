/** Reading what the Worker answers, with the type its contract gives it (docs/API.md, "From the page"). The one place an answer's JSON is read */
import type { Api } from './api-types.ts'

/** A route, as its method and its path: `GET /api/v2/shares/{shareId}` */
export type Route = keyof Api
export type Answer<R extends Route> = Api[R]['answer']

/**
 * What a route's response says. It is not checked: a newer Worker may say more than this version of the app knows
 * (docs/FORWARD_COMPATIBILITY.md)
 */
export async function answerOf<R extends Route>(_route: R, response: Response): Promise<Answer<R>> {
  return response.status === 204 ? undefined : await response.json()
}

/** What a refusal says, if it says anything: the reason, in words or as a code. An answer that is not the Worker's own says nothing */
export async function refusalOf(response: Response): Promise<{ error?: string; reason?: string }> {
  let said: Record<string, unknown> | null = null
  try {
    said = await response.json()
  } catch {
    // (not JSON: it says nothing)
  }
  const { error, reason } = said ?? {}
  return {
    ...(typeof error === 'string' && { error }),
    ...(typeof reason === 'string' && { reason }),
  }
}
