import type { Env } from './env.ts'
import { Refusal, refusing } from './http.ts'
import { authenticate, SESSION_PROVIDER, sessionProvider } from './identity.ts'

const PATH = /^\/api\/setlists\/([A-Za-z0-9_-]{1,64})\/access$/

/** Locate a setlist for the account that owns it or can read its church's teams. */
export function setlistAccess(request: Request, env: Env, path: string): Promise<Response> | null {
  const id = PATH.exec(path)?.[1]
  if (!id || request.method !== 'GET') return null
  return refusing(async () => {
    if (!env.DB) throw new Refusal(503, 'Setlists are not available')
    const identity = await authenticate(request, [sessionProvider(env)])
    if (!identity || identity.provider !== SESSION_PROVIDER) throw new Refusal(401, 'Sign in first')
    const setlist = await env.DB.prepare(`SELECT s.space_id AS teamId FROM setlists s
      WHERE s.setlist_id = ? AND (s.account_id = ? OR EXISTS (
        SELECT 1 FROM teams t JOIN churches c ON c.church_id = t.church_id
        JOIN church_members m ON m.church_id = c.church_id
        WHERE t.space_id = s.space_id AND c.ended_at IS NULL AND m.account_id = ?))`)
      .bind(id, identity.sub, identity.sub)
      .first<{ teamId: string | null }>()
    if (!setlist) throw new Refusal(404, 'No such setlist')
    return Response.json(setlist, { headers: { 'Cache-Control': 'private, no-store' } })
  })
}
