import type { Env } from './env.ts'
import { jsonResponse, privateResponse, Refusal, refusing } from './http.ts'
import { requireSession } from './identity.ts'
import { query, sql } from './sql.ts'

/** Locate a setlist for the account that owns it or can read its church's teams. */
export function setlistAccess(request: Request, env: Env, id: string): Promise<Response> {
  return refusing(async () => {
    if (!env.DB) throw new Refusal(503, 'Setlists are not available')
    const identity = await requireSession(request, env)
    const setlist = await query(
      env.DB,
      sql`SELECT s.space_id AS teamId FROM setlists s
      WHERE s.setlist_id = ${id} AND (s.account_id = ${identity.sub} OR EXISTS (
        SELECT 1 FROM teams t JOIN churches c ON c.church_id = t.church_id
        JOIN church_members m ON m.church_id = c.church_id
        WHERE t.space_id = s.space_id AND c.ended_at IS NULL AND m.account_id = ${identity.sub}))`
    ).first<{ teamId: string | null }>()
    if (!setlist) throw new Refusal(404, 'No such setlist')
    return jsonResponse(setlist)
  }).then(privateResponse)
}
