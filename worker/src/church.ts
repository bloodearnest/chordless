/**
 * Church creation and settings, and the one-off move of an existing Drive-backed team into a church (`adoptTeam`,
 * docs/CENTRAL_STORAGE.md, step 8).
 */
import { isColour, nextTeamColour } from '../../src/js/colour.ts'
import { isCountryCode } from '../../src/js/countries.ts'
import { newShortCode, normalizeInviteCode } from '../../src/js/invite-code.ts'
import type { MemberRole } from '../../src/js/team-roles.ts'
import { ulid } from '../../src/js/ulid.ts'
import { sha256Hex } from '../../src/js/utils/bytes.ts'
import { nameList } from '../../src/js/utils/name-list.ts'
import type { D1Db } from './d1.ts'
import type { Env } from './env.ts'
import { isRecord, jsonResponse, Refusal, readJson, refusing } from './http.ts'
import { authenticate, type Identity, SESSION_PROVIDER, sessionProvider } from './identity.ts'
import { sendInviteEmail } from './invite-email.ts'

export const CHURCHES_PATH = '/api/churches'
export const isChurchPath = (path: string) =>
  path === CHURCHES_PATH ||
  path === '/api/church-invites/join' ||
  path === '/api/church-invites/lookup' ||
  /^\/api\/churches\/[A-Za-z0-9_-]+\/invites(?:\/[A-Za-z0-9_-]+)?$/.test(path) ||
  /^\/api\/churches\/[A-Za-z0-9_-]+\/teams\/[A-Za-z0-9_-]+\/(?:invites|adopt|colour|name)$/.test(
    path
  ) ||
  /^\/api\/churches\/[A-Za-z0-9_-]+\/teams\/[A-Za-z0-9_-]+\/people\/[A-Za-z0-9_-]+$/.test(path) ||
  /^\/api\/churches\/[A-Za-z0-9_-]+(?:\/(?:members|teams)(?:\/[A-Za-z0-9_-]+)?)?$/.test(path)

function field(value: unknown, name: string, optional = false): string | null {
  if (optional && (value === null || value === undefined || value === '')) return null
  if (
    typeof value !== 'string' ||
    value.trim().length === 0 ||
    value.length > 200 ||
    /\p{Cc}/u.test(value)
  )
    throw new Refusal(400, `Invalid ${name}`)
  return value.trim()
}

export function handleChurch(request: Request, env: Env): Promise<Response> {
  const response = refusing(async () => {
    if (!env.DB) throw new Refusal(503, 'Churches are not available')
    // (before anyone has signed in: the page asks what an invite is for, to welcome them and say what to do)
    if (new URL(request.url).pathname === '/api/church-invites/lookup')
      return lookupInvite(request, env, env.DB)
    const identity = await authenticate(request, [sessionProvider(env)])
    if (!identity || identity.provider !== SESSION_PROVIDER) throw new Refusal(401, 'Sign in first')
    const db = env.DB
    if (new URL(request.url).pathname === '/api/church-invites/join')
      return joinChurch(request, env, db, identity)
    const [id, resource, memberId, subresource, personId] = new URL(request.url).pathname
      .slice(CHURCHES_PATH.length + 1)
      .split('/')
    if (id === 'matches' && request.method === 'GET') {
      const licence = field(new URL(request.url).searchParams.get('licence'), 'CCLI licence')
      const { results } = await db
        .prepare(
          'SELECT name, city, country FROM churches WHERE ccli_licence = ? AND ended_at IS NULL ORDER BY name LIMIT 10'
        )
        .bind(licence)
        .all()
      return jsonResponse(results)
    }
    if (resource === 'members') return manageMembers(request, db, id, memberId, identity.sub)
    if (resource === 'teams' && subresource === 'people')
      return teamPerson(request, db, id, memberId, personId, identity.sub)
    if (resource === 'teams' && subresource === 'colour')
      return setTeamColour(request, db, id, memberId, identity.sub)
    if (resource === 'teams' && subresource === 'name')
      return renameTeam(request, db, id, memberId, identity.sub)
    if (resource === 'teams' && subresource === 'adopt')
      return adoptTeam(request, db, id, memberId, identity)
    if (resource === 'invites') {
      if (request.method === 'GET') return listInvites(db, id, identity.sub)
      if (request.method === 'DELETE') return cancelInvite(db, id, memberId, identity.sub)
      return createInvite(request, env, db, id, undefined, identity)
    }
    // (the route of before an invitation could hold several teams, for a page that has not been updated yet)
    if (resource === 'teams' && subresource === 'invites')
      return createInvite(request, env, db, id, memberId, identity)
    if (resource === 'teams') return manageTeams(request, db, id, memberId, identity)
    if (!id && request.method === 'GET') {
      const { results } = await db
        .prepare(
          'SELECT c.church_id AS id, c.name, c.country, c.city, c.postcode, c.ccli_licence AS ccliLicence, c.licences, m.role FROM churches c JOIN church_members m ON m.church_id = c.church_id WHERE m.account_id = ? AND c.ended_at IS NULL ORDER BY c.name, c.church_id'
        )
        .bind(identity.sub)
        .all<{ licences: string }>()
      return jsonResponse(results.map(row => ({ ...row, licences: JSON.parse(row.licences) })))
    }
    if (id && request.method === 'GET') {
      const row = await db
        .prepare(
          'SELECT c.church_id AS id, c.name, c.country, c.city, c.postcode, c.ccli_licence AS ccliLicence, c.licences, m.role FROM churches c JOIN church_members m ON m.church_id = c.church_id WHERE c.church_id = ? AND m.account_id = ? AND c.ended_at IS NULL'
        )
        .bind(id, identity.sub)
        .first<{ licences: string }>()
      if (!row) throw new Refusal(404, 'No such church')
      return jsonResponse({ ...row, licences: JSON.parse(row.licences) })
    }
    if ((!id && request.method === 'POST') || (id && request.method === 'PUT')) {
      if (id) {
        const member = await db
          .prepare(
            'SELECT m.role FROM church_members m JOIN churches c ON c.church_id = m.church_id WHERE m.church_id = ? AND m.account_id = ? AND c.ended_at IS NULL'
          )
          .bind(id, identity.sub)
          .first<{ role: string }>()
        if (!member) throw new Refusal(404, 'No such church')
        if (member.role !== 'admin')
          throw new Refusal(403, 'Only an admin can change church settings')
      }
      const body = await readJson(request)
      const name = field(body.name, 'name')
      // (a two-letter country code: the form offers a list, and a church made before it kept words, which are saved again as a code)
      const country = field(body.country, 'country')
      if (!isCountryCode(country)) throw new Refusal(400, 'Invalid country')
      const city = field(body.city, 'city')
      const postcode = field(body.postcode, 'postcode', true)
      const licence = field(body.ccliLicence, 'CCLI licence', true)
      const licences = body.licences ?? {}
      if (!isRecord(licences) || JSON.stringify(licences).length > 65536)
        throw new Refusal(400, 'Invalid licences')
      const now = new Date().toISOString()
      if (id) {
        const changed = await db
          .prepare(
            "UPDATE churches SET name = ?, country = ?, city = ?, postcode = ?, ccli_licence = ?, licences = ?, updated_at = ? WHERE church_id = ? AND ended_at IS NULL AND EXISTS (SELECT 1 FROM church_members WHERE church_id = ? AND account_id = ? AND role = 'admin')"
          )
          .bind(
            name,
            country,
            city,
            postcode,
            licence,
            JSON.stringify(licences),
            now,
            id,
            id,
            identity.sub
          )
          .run()
        if (!changed.meta.changes)
          throw new Refusal(403, 'Only an admin can change church settings')
        return jsonResponse({ id })
      }
      const church = ulid()
      const library = ulid()
      const firstTeam = ulid()
      await db.batch([
        db
          .prepare(
            'INSERT INTO churches (church_id, name, country, city, postcode, ccli_licence, licences, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
          )
          .bind(church, name, country, city, postcode, licence, JSON.stringify(licences), now, now),
        db
          .prepare('INSERT INTO libraries (library_id, church_id, created_at) VALUES (?, ?, ?)')
          .bind(library, church, now),
        db
          .prepare(
            "INSERT INTO church_members (church_id, account_id, role, joined_at) VALUES (?, ?, 'admin', ?)"
          )
          .bind(church, identity.sub, now),
        db
          .prepare(
            'INSERT INTO teams (space_id, name, owner_account_id, owner_email, owner_provider, owner_sub, created_at, updated_at, church_id, colour) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
          )
          .bind(
            firstTeam,
            `${name} Worship Team`,
            identity.sub,
            identity.email.toLowerCase(),
            identity.provider,
            identity.sub,
            now,
            now,
            church,
            nextTeamColour([])
          ),
        db
          .prepare('INSERT INTO followed_teams (account_id, space_id) VALUES (?, ?)')
          .bind(identity.sub, firstTeam),
      ])
      return jsonResponse({ id: church }, 201)
    }
    throw new Refusal(404, 'Not found')
  })
  return response.then(answer => {
    const headers = new Headers(answer.headers)
    headers.set('Cache-Control', 'no-store')
    return new Response(answer.body, { status: answer.status, headers })
  })
}

/**
 * Church-wide membership; the last active admin cannot remove or demote themselves. Anyone may leave the church themselves (a
 * DELETE of their own membership); everything else is an admin's.
 */
async function manageMembers(
  request: Request,
  db: D1Db,
  church: string,
  target: string | undefined,
  account: string
): Promise<Response> {
  const actor = await db
    .prepare(
      'SELECT m.role FROM church_members m JOIN churches c ON c.church_id = m.church_id WHERE m.church_id = ? AND m.account_id = ? AND c.ended_at IS NULL'
    )
    .bind(church, account)
    .first<{ role: string }>()
  if (!actor) throw new Refusal(404, 'No such church')
  if (!target && request.method === 'GET') {
    // An admin sees an address where a person has no name (so an account is not left as an id); others see names only. `me` is
    // the person asking, so the page can offer them to leave
    const { results } = await db
      .prepare(
        'SELECT m.account_id AS id, a.name, m.role, m.joined_at AS joinedAt, CASE WHEN ? THEN (SELECT min(e.email) FROM account_emails e WHERE e.account_id = m.account_id) END AS email, m.account_id = ? AS me FROM church_members m JOIN accounts a ON a.account_id = m.account_id WHERE m.church_id = ? ORDER BY a.name, m.account_id'
      )
      .bind(actor.role === 'admin' ? 1 : 0, account, church)
      .all()
    return jsonResponse(results)
  }
  if (!target || !['PUT', 'DELETE'].includes(request.method)) throw new Refusal(404, 'Not found')
  const leaving = request.method === 'DELETE' && target === account
  if (actor.role !== 'admin' && !leaving) throw new Refusal(403, 'Only an admin can manage members')
  const existing = await db
    .prepare('SELECT role FROM church_members WHERE church_id = ? AND account_id = ?')
    .bind(church, target)
    .first<{ role: string }>()
  if (!existing) throw new Refusal(404, 'No such member')
  const role = request.method === 'PUT' ? (await readJson(request)).role : null
  if (request.method === 'PUT' && !['admin', 'writer', 'reader'].includes(String(role)))
    throw new Refusal(400, 'Invalid role')
  const safeguard =
    " AND EXISTS (SELECT 1 FROM church_members a JOIN churches c ON c.church_id = a.church_id WHERE a.church_id = ? AND a.account_id = ? AND a.role = 'admin' AND c.ended_at IS NULL) AND (role <> 'admin' OR ? = 'admin' OR EXISTS (SELECT 1 FROM church_members other WHERE other.church_id = ? AND other.role = 'admin' AND other.account_id <> ?))"
  const mutation =
    request.method === 'DELETE'
      ? actor.role === 'admin'
        ? db
            .prepare(
              `DELETE FROM church_members WHERE church_id = ? AND account_id = ?${safeguard}`
            )
            .bind(church, target, church, account, null, church, target)
        : // (a member who is not an admin leaves: only their own membership, and no one is left without an admin by it)
          db
            .prepare('DELETE FROM church_members WHERE church_id = ? AND account_id = ?')
            .bind(church, target)
      : db
          .prepare(
            `UPDATE church_members SET role = ? WHERE church_id = ? AND account_id = ?${safeguard}`
          )
          .bind(role, church, target, church, account, role, church, target)
  const result =
    request.method === 'DELETE'
      ? (
          await db.batch([
            mutation,
            db
              .prepare(
                'DELETE FROM followed_teams WHERE account_id = ? AND space_id IN (SELECT space_id FROM teams WHERE church_id = ?) AND NOT EXISTS (SELECT 1 FROM church_members WHERE church_id = ? AND account_id = ?)'
              )
              .bind(target, church, church, target),
          ])
        )[0]
      : await mutation.run()
  if (!result.meta.changes) throw new Refusal(409, 'The last admin cannot leave or be removed')
  return new Response(null, { status: 204 })
}

/** Teams of a church: everyone reads; admins create, archive, restore and (once archived) delete. */
async function manageTeams(
  request: Request,
  db: D1Db,
  church: string,
  target: string | undefined,
  identity: Identity
): Promise<Response> {
  const actor = await db
    .prepare(
      'SELECT m.role FROM church_members m JOIN churches c ON c.church_id = m.church_id WHERE m.church_id = ? AND m.account_id = ? AND c.ended_at IS NULL'
    )
    .bind(church, identity.sub)
    .first<{ role: string }>()
  if (!actor) throw new Refusal(404, 'No such church')
  if (!target && request.method === 'GET') {
    const { results } = await db
      .prepare(
        // `followed` is what the stored name is: whether the team is the person's, which it is for a team they are on, and for every
        // team to an admin (who runs the church). Who is on a team is shown to an admin only.
        'SELECT t.space_id AS id, t.name, t.colour, t.ended_at AS archivedAt, (? OR EXISTS (SELECT 1 FROM followed_teams f WHERE f.space_id = t.space_id AND f.account_id = ?)) AS followed, CASE WHEN ? THEN (SELECT json_group_array(f.account_id) FROM followed_teams f WHERE f.space_id = t.space_id) END AS people FROM teams t WHERE t.church_id = ? ORDER BY t.name, t.space_id'
      )
      .bind(actor.role === 'admin' ? 1 : 0, identity.sub, actor.role === 'admin' ? 1 : 0, church)
      .all<{ people: string | null }>()
    return jsonResponse(
      results.map(row => ({ ...row, people: row.people ? JSON.parse(row.people) : undefined }))
    )
  }
  if (actor.role !== 'admin') throw new Refusal(403, 'Only an admin can manage teams')
  const now = new Date().toISOString()
  if (!target && request.method === 'POST') {
    const name = field((await readJson(request)).name, 'name')
    const id = ulid()
    // (it starts with the palette's next colour that the church's other teams do not have; an admin may change it to any)
    const { results: others } = await db
      .prepare('SELECT colour FROM teams WHERE church_id = ?')
      .bind(church)
      .all<{ colour: string | null }>()
    const colour = nextTeamColour(others.map(other => other.colour))
    const result = await db
      .prepare(
        "INSERT INTO teams (space_id, name, owner_account_id, owner_email, owner_provider, owner_sub, created_at, updated_at, church_id, colour) SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM church_members m JOIN churches c ON c.church_id = m.church_id WHERE m.church_id = ? AND m.account_id = ? AND m.role = 'admin' AND c.ended_at IS NULL)"
      )
      .bind(
        id,
        name,
        identity.sub,
        identity.email.toLowerCase(),
        identity.provider,
        identity.sub,
        now,
        now,
        church,
        colour,
        church,
        identity.sub
      )
      .run()
    /* v8 ignore next -- another request can remove the admin after the access check */
    if (!result.meta.changes) throw new Refusal(403, 'Only an admin can manage teams')
    return jsonResponse({ id }, 201)
  }
  if (target && request.method === 'DELETE' && new URL(request.url).searchParams.has('permanent')) {
    // only a team that has been archived: archiving is the step that asks "are you sure" first, and it stops the team being used
    // (what it holds goes with it: setlists, people and follows are deleted with the team, the church's songs stay)
    const result = await db
      .prepare(
        "DELETE FROM teams WHERE space_id = ? AND church_id = ? AND ended_at IS NOT NULL AND EXISTS (SELECT 1 FROM church_members m JOIN churches c ON c.church_id = m.church_id WHERE m.church_id = ? AND m.account_id = ? AND m.role = 'admin' AND c.ended_at IS NULL)"
      )
      .bind(target, church, church, identity.sub)
      .run()
    if (!result.meta.changes) throw new Refusal(404, 'No such archived team')
    return new Response(null, { status: 204 })
  }
  if (target && (request.method === 'DELETE' || request.method === 'PUT')) {
    const archived = request.method === 'DELETE' ? now : null
    const result = await db
      .prepare(
        "UPDATE teams SET ended_at = ?, updated_at = ? WHERE space_id = ? AND church_id = ? AND EXISTS (SELECT 1 FROM church_members m JOIN churches c ON c.church_id = m.church_id WHERE m.church_id = ? AND m.account_id = ? AND m.role = 'admin' AND c.ended_at IS NULL)"
      )
      .bind(archived, now, target, church, church, identity.sub)
      .run()
    if (!result.meta.changes) throw new Refusal(404, 'No such team')
    return new Response(null, { status: 204 })
  }
  throw new Refusal(404, 'Not found')
}

/**
 * Move an existing Drive-backed team into a church (step 8): its members become the church's members (the higher role where a
 * person is in both), and the team becomes one of the church's teams, keeping its id, so its setlist URLs and the devices'
 * spaces carry on. One change, all or none. It only changes who the server says the team belongs to: what the team holds
 * is sent by its members' devices (a device that learns its team is a church's moves its songs and setlists up), and Drive
 * is left as it is. Asking again for a team that is already the church's changes nothing.
 *
 * By someone who is an admin of the church and of the team (or its owner): the church is theirs, and so is the team.
 */
async function adoptTeam(
  request: Request,
  db: D1Db,
  church: string,
  team: string | undefined,
  actor: Identity
): Promise<Response> {
  if (request.method !== 'POST' || !team) throw new Refusal(404, 'Not found')
  const admin = await db
    .prepare(
      "SELECT 1 AS yes FROM church_members m JOIN churches c ON c.church_id = m.church_id WHERE m.church_id = ? AND m.account_id = ? AND m.role = 'admin' AND c.ended_at IS NULL"
    )
    .bind(church, actor.sub)
    .first()
  if (!admin) throw new Refusal(404, 'No such church')
  const row = await db
    .prepare(
      `SELECT t.church_id AS church, (t.owner_account_id = ? OR EXISTS (
         SELECT 1 FROM team_members m WHERE m.space_id = t.space_id AND m.account_id = ? AND m.role = 'admin')) AS mine
       FROM teams t WHERE t.space_id = ? AND t.ended_at IS NULL`
    )
    .bind(actor.sub, actor.sub, team)
    .first<{ church: string | null; mine: number }>()
  // (a team that is not the person's is not described to them)
  if (!row || !row.mine) throw new Refusal(404, 'No such team')
  if (row.church === church) return jsonResponse({ teamId: team, churchId: church, already: true })
  if (row.church) throw new Refusal(409, 'This team already belongs to another church')
  const now = new Date().toISOString()
  await db.batch([
    db
      .prepare(
        `INSERT INTO church_members (church_id, account_id, role, joined_at)
         SELECT ?, m.account_id, m.role, ? FROM team_members m WHERE m.space_id = ?
         ON CONFLICT (church_id, account_id) DO UPDATE SET role = CASE
           WHEN excluded.role = 'admin' OR church_members.role = 'admin' THEN 'admin'
           WHEN excluded.role = 'writer' OR church_members.role = 'writer' THEN 'writer'
           ELSE 'reader' END`
      )
      .bind(church, now, team),
    // (the owner is a member of the church, whatever the team's list says)
    db
      .prepare(
        `INSERT OR IGNORE INTO church_members (church_id, account_id, role, joined_at)
         SELECT ?, t.owner_account_id, 'admin', ? FROM teams t WHERE t.space_id = ? AND t.owner_account_id IS NOT NULL`
      )
      .bind(church, now, team),
    db
      .prepare(
        'UPDATE teams SET church_id = ?, updated_at = ? WHERE space_id = ? AND church_id IS NULL AND ended_at IS NULL'
      )
      .bind(church, now, team),
    // The team's people follow it, as they did: a church team that is not followed is not on their home page
    db
      .prepare(
        `INSERT OR IGNORE INTO followed_teams (account_id, space_id)
         SELECT m.account_id, m.space_id FROM team_members m WHERE m.space_id = ?
         UNION SELECT t.owner_account_id, t.space_id FROM teams t WHERE t.space_id = ? AND t.owner_account_id IS NOT NULL`
      )
      .bind(team, team),
  ])
  const members = await db
    .prepare('SELECT count(*) AS n FROM church_members WHERE church_id = ?')
    .bind(church)
    .first<{ n: number }>()
  return jsonResponse({ teamId: team, churchId: church, members: (members as { n: number }).n })
}

/** The live teams of a church among `teams` (a JSON array of ids), in the order of the array */
async function liveTeams(
  db: D1Db,
  church: string,
  teams: string
): Promise<{ id: string; name: string }[]> {
  const { results } = await db
    .prepare(
      'SELECT space_id AS id, name FROM teams WHERE church_id = ? AND ended_at IS NULL AND space_id IN (SELECT value FROM json_each(?))'
    )
    .bind(church, teams)
    .all<{ id: string; name: string }>()
  const order = JSON.parse(teams) as string[]
  return [...results].sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id))
}

/** The most teams one invitation names (a church has a few) */
const MOST_TEAMS_PER_INVITE = 50

/**
 * Create a one-use invite to a church, onto one or more of its teams, and email it to the address it is for; the secret
 * itself is never stored. The teams are `body.teams`, or the one the route names (the route of before an invitation could
 * hold several). Only an admin of the church may, and only onto teams of it that are live: anything else is "no such team".
 * The invite is made whether or not the mail goes (held back by a limit, or it could not be sent): the answer says which,
 * and the admin passes the link on themselves. An invite that has run out is deleted when the next is made.
 */
async function createInvite(
  request: Request,
  env: Env,
  db: D1Db,
  church: string,
  routeTeam: string | undefined,
  actor: Identity
): Promise<Response> {
  if (request.method !== 'POST') throw new Refusal(404, 'Not found')
  const body = await readJson(request)
  const role = body.role
  if (!['admin', 'writer', 'reader'].includes(String(role))) throw new Refusal(400, 'Invalid role')
  const email = field(body.email, 'email')?.toLowerCase()
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Refusal(400, 'Invalid email')
  const asked: unknown = routeTeam ? [routeTeam] : body.teams
  if (!Array.isArray(asked) || asked.length === 0 || asked.length > MOST_TEAMS_PER_INVITE)
    throw new Refusal(400, 'Invalid teams')
  const teams = [...new Set(asked.map(each => field(each, 'team') as string))]
  const now = new Date()
  const expires = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000).toISOString()
  await db.prepare('DELETE FROM church_invites WHERE expires_at < ?').bind(now.toISOString()).run()
  const insert = db.prepare(
    "INSERT INTO church_invites (id, church_id, teams, email, role, created_by, created_at, expires_at) SELECT ?, c.church_id, ?, ?, ?, ?, ?, ? FROM churches c JOIN church_members m ON m.church_id = c.church_id WHERE c.church_id = ? AND c.ended_at IS NULL AND m.account_id = ? AND m.role = 'admin' AND (SELECT COUNT(*) FROM teams t WHERE t.church_id = c.church_id AND t.ended_at IS NULL AND t.space_id IN (SELECT value FROM json_each(?))) = ?"
  )
  const listed = JSON.stringify(teams)
  let code = ''
  let hash = ''
  let result: { meta: { changes: number } } | undefined
  // (a code is 40 bits and unique among the invites there are: one that is taken is made again)
  for (let attempt = 0; !result; attempt++) {
    code = newShortCode()
    hash = await sha256Hex(code)
    try {
      result = await insert
        .bind(
          hash,
          listed,
          email,
          role,
          actor.email.toLowerCase(),
          now.toISOString(),
          expires,
          church,
          actor.sub,
          listed,
          teams.length
        )
        .run()
    } catch (error) {
      if (attempt >= 4 || !/UNIQUE/i.test(String(error))) throw error
    }
  }
  if (!result.meta.changes) throw new Refusal(404, 'No such team')
  const named = await liveTeams(db, church, listed)
  const emailed = await sendInviteEmail(
    env,
    {
      origin: new URL(request.url).origin,
      spaceId: teams[0],
      teamName: nameList(named.map(team => team.name)),
      role: role as MemberRole,
      to: email,
      by: actor,
      code,
    },
    now
  )
  if (emailed)
    await db
      .prepare('UPDATE church_invites SET emailed_at = ? WHERE id = ?')
      .bind(now.toISOString(), hash)
      .run()
  return jsonResponse({ code, expiresAt: expires, emailed }, 201)
}

/**
 * GET /api/churches/<id>/invites: the invitations to the church that are still good, for an admin of it to see and cancel (nobody
 * else is told there are any). `id` is the hash of the code, which says nothing of the code: it is only what to cancel by. Each
 * names the live teams it is onto, and whether Chordless emailed it.
 */
async function listInvites(db: D1Db, church: string, account: string): Promise<Response> {
  const now = new Date().toISOString()
  const admin = await db
    .prepare(
      "SELECT 1 AS found FROM church_members m JOIN churches c ON c.church_id = m.church_id WHERE m.church_id = ? AND m.account_id = ? AND m.role = 'admin' AND c.ended_at IS NULL"
    )
    .bind(church, account)
    .first()
  if (!admin) throw new Refusal(404, 'No such church')
  const { results } = await db
    .prepare(
      'SELECT id, email, role, teams, created_at AS createdAt, expires_at AS expiresAt, emailed_at AS emailedAt FROM church_invites WHERE church_id = ? AND expires_at > ? ORDER BY created_at, id'
    )
    .bind(church, now)
    .all<{
      id: string
      email: string
      role: string
      teams: string
      createdAt: string
      expiresAt: string
      emailedAt: string | null
    }>()
  const live = new Map(
    (
      await db
        .prepare('SELECT space_id AS id, name FROM teams WHERE church_id = ? AND ended_at IS NULL')
        .bind(church)
        .all<{ id: string; name: string }>()
    ).results.map(team => [team.id, team.name])
  )
  return jsonResponse(
    results.map(({ teams, emailedAt, ...invite }) => ({
      ...invite,
      teams: (JSON.parse(teams) as string[]).flatMap(id =>
        live.has(id) ? [{ id, name: live.get(id) as string }] : []
      ),
      emailed: emailedAt !== null,
    }))
  )
}

/** DELETE /api/churches/<id>/invites/<invite>: an admin of the church cancels an invitation, whose link then stops working */
async function cancelInvite(
  db: D1Db,
  church: string,
  invite: string | undefined,
  account: string
): Promise<Response> {
  if (!invite) throw new Refusal(404, 'Not found')
  const result = await db
    .prepare(
      "DELETE FROM church_invites WHERE id = ? AND church_id = ? AND EXISTS (SELECT 1 FROM church_members m JOIN churches c ON c.church_id = m.church_id WHERE m.church_id = ? AND m.account_id = ? AND m.role = 'admin' AND c.ended_at IS NULL)"
    )
    .bind(invite, church, church, account)
    .run()
  if (!result.meta.changes) throw new Refusal(404, 'No such invitation')
  return new Response(null, { status: 204 })
}

/** Whether this sender may look an invite up now (a limit that cannot be asked allows it) */
async function allowInviteLookup(request: Request, env: Env): Promise<boolean> {
  if (!env.INVITE_LOOKUP) return true
  try {
    const key = request.headers.get('CF-Connecting-IP') ?? 'unknown'
    return (await env.INVITE_LOOKUP.limit({ key })).success !== false
  } catch {
    return true
  }
}

/** An invite that has not run out, by its code's hash, with its church (a church that has ended has none) */
async function liveInvite(db: D1Db, hash: string, now: string) {
  return db
    .prepare(
      'SELECT i.church_id, i.teams, i.role, i.email, c.name AS churchName FROM church_invites i JOIN churches c ON c.church_id = i.church_id WHERE i.id = ? AND i.expires_at > ? AND c.ended_at IS NULL'
    )
    .bind(hash, now)
    .first<{ church_id: string; teams: string; role: string; email: string; churchName: string }>()
}

/**
 * POST /api/church-invites/lookup {code}: what an invite is for, before anyone has signed in, so the page can welcome
 * them ("You are invited to join Sunday Worship and Youth at St Mary as a team member") and say what to do. It tells whoever
 * holds the code the teams, the church, the role and the address the invite was sent to: the code is a secret meant for that
 * person. A code that is not good is just that, whatever the reason; one of the wrong shape makes no query; and a
 * sender's lookups are limited (docs/SECURITY.md). `teamId` and `teamName` are the first team's, for a page that is
 * older than invitations to several.
 */
async function lookupInvite(request: Request, env: Env, db: D1Db): Promise<Response> {
  if (request.method !== 'POST') throw new Refusal(404, 'Not found')
  if (!(await allowInviteLookup(request, env)))
    throw new Refusal(429, 'Too many tries: wait a minute')
  const code = normalizeInviteCode(field((await readJson(request)).code, 'code') as string)
  if (!code) throw new Refusal(404, 'This invite is not valid')
  const invite = await liveInvite(db, await sha256Hex(code), new Date().toISOString())
  const teams = invite ? await liveTeams(db, invite.church_id, invite.teams) : []
  if (!invite || teams.length === 0) throw new Refusal(404, 'This invite is not valid')
  return jsonResponse({
    teamId: teams[0].id,
    teamName: teams[0].name,
    teams,
    role: invite.role,
    email: invite.email,
    churchName: invite.churchName,
  })
}

/**
 * Redeem atomically: the invitation is consumed once, and puts the person on every team of it that is still live. It never
 * changes the role of someone who is a member already, who is put on the teams all the same.
 */
async function joinChurch(
  request: Request,
  env: Env,
  db: D1Db,
  identity: Identity
): Promise<Response> {
  if (request.method !== 'POST') throw new Refusal(404, 'Not found')
  const body = await readJson(request)
  const given = field(body.teamId, 'team', true)
  const code = normalizeInviteCode(field(body.code, 'code') as string)
  if (!code) throw new Refusal(404, 'Invalid or expired invitation')
  const hash = await sha256Hex(code)
  // (a code on its own, typed in, is found by its hash: that is a way to guess, so it is limited as a lookup is)
  if (!given && !(await allowInviteLookup(request, env)))
    throw new Refusal(429, 'Too many tries: wait a minute')
  const now = new Date().toISOString()
  const invite = await liveInvite(db, hash, now)
  // (a team given with the code is one it names)
  if (!invite || (given && !(JSON.parse(invite.teams) as string[]).includes(given)))
    throw new Refusal(404, 'Invalid or expired invitation')
  const teams = await liveTeams(db, invite.church_id, invite.teams)
  if (teams.length === 0) throw new Refusal(404, 'Invalid or expired invitation')
  if (invite.role === 'admin' && invite.email !== identity.email.toLowerCase())
    throw new Refusal(403, 'This admin invitation is for another address')
  const member = await db
    .prepare('SELECT role FROM church_members WHERE church_id = ? AND account_id = ?')
    .bind(invite.church_id, identity.sub)
    .first()
  const results = await db.batch([
    db
      .prepare(
        "INSERT OR IGNORE INTO church_members (church_id, account_id, role, joined_at, invited_as) SELECT i.church_id, ?, i.role, ?, CASE WHEN i.email = ? THEN NULL ELSE i.email END FROM church_invites i JOIN churches c ON c.church_id = i.church_id WHERE i.id = ? AND i.expires_at > ? AND c.ended_at IS NULL AND (i.role <> 'admin' OR i.email = ?)"
      )
      .bind(
        identity.sub,
        now,
        identity.email.toLowerCase(),
        hash,
        now,
        identity.email.toLowerCase()
      ),
    db
      .prepare(
        'INSERT OR IGNORE INTO followed_teams (account_id, space_id) SELECT ?, t.space_id FROM church_invites i, json_each(i.teams) j JOIN teams t ON t.space_id = j.value AND t.church_id = i.church_id AND t.ended_at IS NULL WHERE i.id = ? AND i.expires_at > ? AND EXISTS (SELECT 1 FROM church_members WHERE church_id = i.church_id AND account_id = ?)'
      )
      .bind(identity.sub, hash, now, identity.sub),
    db
      .prepare(
        'DELETE FROM church_invites WHERE id = ? AND expires_at > ? AND EXISTS (SELECT 1 FROM church_members WHERE church_id = church_invites.church_id AND account_id = ?)'
      )
      .bind(hash, now, identity.sub),
  ])
  // (someone who is a member joins nothing: it is the invitation that was used or not)
  /* v8 ignore next 2 -- a concurrent redemption can consume the invite after it was read */
  if ((!member && !results[0].meta.changes) || !results[2].meta.changes)
    throw new Refusal(409, 'Invitation already used')
  return jsonResponse({
    churchId: invite.church_id,
    teamId: teams[0].id,
    teams: teams.map(team => team.id),
  })
}

/**
 * An admin chooses the colour a team's setlists are tagged with, or clears it (`{ colour: null }`, back to the palette's next).
 * A colour is `#rrggbb`, kept lower case. Only an admin of the church, and not for an archived team or an ended church.
 */
async function setTeamColour(
  request: Request,
  db: D1Db,
  church: string,
  team: string | undefined,
  account: string
): Promise<Response> {
  if (request.method !== 'PUT') throw new Refusal(404, 'Not found')
  const { colour } = await readJson(request)
  if (colour !== null && !(typeof colour === 'string' && isColour(colour)))
    throw new Refusal(400, 'Invalid colour')
  const result = await db
    .prepare(
      "UPDATE teams SET colour = ?, updated_at = ? WHERE space_id = ? AND church_id = ? AND ended_at IS NULL AND EXISTS (SELECT 1 FROM church_members m JOIN churches c ON c.church_id = m.church_id WHERE m.church_id = ? AND m.account_id = ? AND m.role = 'admin' AND c.ended_at IS NULL)"
    )
    .bind(
      colour === null ? null : (colour as string).toLowerCase(),
      new Date().toISOString(),
      team,
      church,
      church,
      account
    )
    .run()
  if (!result.meta.changes) throw new Refusal(404, 'No such team')
  return new Response(null, { status: 204 })
}

/**
 * An admin renames a team (`{ name }`, as a new team's name is given: text, trimmed, up to 200 characters, no control
 * characters). Only an admin of the church, and not an archived team or an ended church. Every device takes the new name at its
 * next check of the teams; what a setlist says of its team is the team's id, so nothing else changes.
 */
async function renameTeam(
  request: Request,
  db: D1Db,
  church: string,
  team: string | undefined,
  account: string
): Promise<Response> {
  if (request.method !== 'PUT') throw new Refusal(404, 'Not found')
  const name = field((await readJson(request)).name, 'name')
  const result = await db
    .prepare(
      "UPDATE teams SET name = ?, updated_at = ? WHERE space_id = ? AND church_id = ? AND ended_at IS NULL AND EXISTS (SELECT 1 FROM church_members m JOIN churches c ON c.church_id = m.church_id WHERE m.church_id = ? AND m.account_id = ? AND m.role = 'admin' AND c.ended_at IS NULL)"
    )
    .bind(name, new Date().toISOString(), team, church, church, account)
    .run()
  if (!result.meta.changes) throw new Refusal(404, 'No such team')
  return new Response(null, { status: 204 })
}

/** An admin puts a member of the church on a team, or takes them off (a person does not choose their teams) */
async function teamPerson(
  request: Request,
  db: D1Db,
  church: string,
  team: string | undefined,
  person: string | undefined,
  admin: string
): Promise<Response> {
  if (!team || !person || !['PUT', 'DELETE'].includes(request.method))
    throw new Refusal(404, 'Not found')
  const allowed = await db
    .prepare(
      "SELECT 1 AS ok FROM teams t JOIN churches c ON c.church_id = t.church_id JOIN church_members m ON m.church_id = c.church_id WHERE t.space_id = ? AND t.church_id = ? AND t.ended_at IS NULL AND c.ended_at IS NULL AND m.account_id = ? AND m.role = 'admin'"
    )
    .bind(team, church, admin)
    .first()
  if (!allowed) throw new Refusal(404, 'No such team')
  if (request.method === 'PUT') {
    const result = await db
      .prepare(
        'INSERT OR IGNORE INTO followed_teams (account_id, space_id) SELECT m.account_id, ? FROM church_members m WHERE m.church_id = ? AND m.account_id = ?'
      )
      .bind(team, church, person)
      .run()
    if (!result.meta.changes && !(await onTeam(db, team, person)))
      throw new Refusal(404, 'No such member')
  } else {
    await db
      .prepare('DELETE FROM followed_teams WHERE account_id = ? AND space_id = ?')
      .bind(person, team)
      .run()
  }
  return new Response(null, { status: 204 })
}

async function onTeam(db: D1Db, team: string, person: string): Promise<boolean> {
  return Boolean(
    await db
      .prepare('SELECT 1 AS ok FROM followed_teams WHERE space_id = ? AND account_id = ?')
      .bind(team, person)
      .first()
  )
}
