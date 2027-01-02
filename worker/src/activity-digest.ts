/**
 * The daily email of what changed in a church's library, for an admin who asked for it (docs/LIBRARY_HISTORY.md, slice 4). The cron
 * (`wrangler.toml [triggers]`) runs it once a day. Each church admin who turned it on gets one email per church: the entries since the last
 * one, without their own and the baselines, an import as one line. It names the church, the kinds, the songs' titles and counts, links to
 * the feed and says how to turn it off: no lyrics, no chart, and not who did what.
 *
 * Where the email has got to is kept with the membership (`church_members.activity_digest_id`) and moves only once Cloudflare has taken the
 * message, so one that could not be sent is sent again the next day. A failure is logged with its code and nothing of the email, since a cron
 * has no request: the daily run is a span of its own (`daily.ts`), and a failure is recorded on it as well.
 */
import { activityWordNow } from '../../src/js/old-names.ts'
import type { D1Db } from './d1.ts'
import type { Env } from './env.ts'
import { query, sql } from './sql.ts'
import { recordError } from './trace.ts'

/** Who the summary comes from: the same Email Sending subdomain as the sign-in codes and invites (infra/cloudflare) */
export const DIGEST_SENDER = { email: 'activity@mail.chordless.app', name: 'Chordless' }
/** The most titles an email lists before it says how many more there are */
const MAX_TITLES = 20
/** The most items one church's email is made of, and the most admins one run writes to (the rest are written to the next day) */
const MAX_ITEMS = 1000
const MAX_RECIPIENTS = 500

export interface DigestItem {
  kind: string
  title: string | null
  /** How many songs the item is: more than one for an import's */
  count: number
}

/** The groups an email puts items under, in order: the kinds of each */
const SECTIONS: { heading: string; kinds: string[] }[] = [
  { heading: 'Added', kinds: ['import', 'version'] },
  { heading: 'Changed', kinds: ['edit', 'regenerate', 'rename', 'default', 'revert'] },
  { heading: 'Deleted', kinds: ['delete'] },
  { heading: 'Restored', kinds: ['restore'] },
]
/** The church's people are said in numbers, not names: an email is a less private place than the app, and the link goes to the names */
const PEOPLE: [string, string][] = [
  ['invited', 'invited'],
  ['joined', 'joined'],
  ['removed', 'removed'],
  ['left', 'left'],
]

/** The email for a church: null where there is nothing to say */
export function digestEmail(
  origin: string,
  church: { id: string; name: string },
  items: DigestItem[]
) {
  if (items.length === 0) return null
  // (a name someone chose goes into the text and the subject, not into a header: no line breaks)
  const name = church.name.replace(/\s+/g, ' ').trim()
  const lines: string[] = [
    `${items.length === 1 ? 'One change' : `${items.length} changes`} to the library of ${name} since the last summary.`,
    '',
  ]
  for (const { heading, kinds } of SECTIONS) {
    const section = items.filter(item => kinds.includes(item.kind))
    if (section.length === 0) continue
    lines.push(`${heading} (${section.length})`)
    for (const item of section.slice(0, MAX_TITLES))
      lines.push(
        `  ${item.count > 1 ? `${item.count} songs, imported together` : (item.title ?? 'a song that is no longer here')}`
      )
    if (section.length > MAX_TITLES) lines.push(`  and ${section.length - MAX_TITLES} more`)
    lines.push('')
  }
  const people = PEOPLE.map(
    ([kind, word]) => [word, items.filter(item => item.kind === kind).length] as const
  ).filter(([, n]) => n > 0)
  if (people.length) {
    lines.push('People')
    for (const [word, n] of people) lines.push(`  ${n} ${n === 1 ? 'person' : 'people'} ${word}`)
    lines.push('')
  }
  const church_ = `${origin}/account/church/${encodeURIComponent(church.id)}`
  lines.push(
    'See all of it, and put anything back if it was a mistake (an admin can):',
    '',
    `${church_}/activity`,
    '',
    'You asked for this daily summary as an admin of the church. To stop it, turn it off on the church’s page:',
    '',
    church_,
    ''
  )
  return {
    subject: `${name}: ${items.length === 1 ? 'a change' : `${items.length} changes`} to the library`,
    text: lines.join('\n'),
  }
}

interface Recipient {
  church: string
  account: string
  after: string | null
  name: string
  library: string
}

/** One church's email for one admin; whether one was handed over (nothing to say, or a failure, is not) */
async function digestFor(
  env: Env,
  db: D1Db,
  recipient: Recipient,
  origin: string
): Promise<'sent' | 'nothing' | 'failed'> {
  const newest = await query(
    db,
    sql`SELECT max(activity_id) AS id
      FROM activity
      WHERE library_id = ${recipient.library} OR church_id = ${recipient.church}`
  ).first<{ id: string | null }>()
  const upTo = (newest as { id: string | null }).id
  if (upTo === null || upTo === recipient.after) return 'nothing'
  const { results } = await query(
    db,
    sql`SELECT a.kind, s.title,
      CASE WHEN a.batch_id IS NULL THEN 1 ELSE (SELECT count(*) FROM activity b WHERE b.library_id = a.library_id AND b.batch_id = a.batch_id) END AS count
      FROM activity a LEFT JOIN library_songs s ON s.library_id = a.library_id AND s.song_uuid = a.song_uuid
      WHERE (a.library_id = ${recipient.library} OR a.church_id = ${recipient.church}) AND a.activity_id <= ${upTo}
        AND (${recipient.after} IS NULL OR a.activity_id > ${recipient.after}) AND a.kind <> 'baseline'
        AND (a.actor_account_id IS NULL OR a.actor_account_id <> ${recipient.account})
        AND (a.batch_id IS NULL OR a.activity_id = (SELECT max(b.activity_id) FROM activity b WHERE b.library_id = a.library_id AND b.batch_id = a.batch_id))
      ORDER BY a.activity_id LIMIT ${MAX_ITEMS}`
  ).all<DigestItem>()
  const email = digestEmail(
    origin,
    { id: recipient.church, name: recipient.name },
    results.map(each => ({ ...each, kind: activityWordNow(each.kind) }))
  )
  if (email) {
    // (only an address that is proved to be theirs: a login's may not be. The one they last signed in with, if it is)
    const address = await query(
      db,
      sql`SELECT e.email
      FROM account_emails e
      LEFT JOIN account_identities i ON i.account_id = e.account_id AND lower(i.email) = e.email
      WHERE e.account_id = ${recipient.account}
      ORDER BY i.last_seen_at DESC, e.created_at, e.email LIMIT 1`
    ).first<{ email: string }>()
    if (!address || !env.EMAIL) return 'failed'
    try {
      await env.EMAIL.send({ to: address.email, from: DIGEST_SENDER, ...email })
    } catch (error) {
      recordError(error)
      // (the code says why; nothing of the email, or of who it was for, is logged)
      console.error(
        '[ActivityDigest] An email could not be sent:',
        (error as { code?: string }).code ?? 'unknown'
      )
      return 'failed'
    }
  }
  // (what was covered, own changes and baselines too: only once the email is away, so a failed one is tried again tomorrow)
  await query(
    db,
    sql`UPDATE church_members SET activity_digest_id = ${upTo}
      WHERE church_id = ${recipient.church} AND account_id = ${recipient.account} AND activity_digest = 1`
  ).run()
  return email ? 'sent' : 'nothing'
}

/** The daily run: an email for each admin who asked for one and has something to be told */
export async function runActivityDigests(
  env: Env,
  origin = env.APP_ORIGIN ?? 'https://chordless.app'
): Promise<{ sent: number; failed: number }> {
  const db = env.DB
  const counts = { sent: 0, failed: 0 }
  if (!db) return counts
  const { results } = await query(
    db,
    sql`SELECT m.church_id AS church, m.account_id AS account, m.activity_digest_id AS after, c.name, l.library_id AS library
      FROM church_members m JOIN churches c ON c.church_id = m.church_id JOIN libraries l ON l.church_id = m.church_id
      WHERE m.activity_digest = 1 AND m.role = 'admin' AND c.ended_at IS NULL
      ORDER BY m.church_id, m.account_id LIMIT ${MAX_RECIPIENTS}`
  ).all<Recipient>()
  for (const recipient of results) {
    try {
      const outcome = await digestFor(env, db, recipient, origin)
      if (outcome === 'sent') counts.sent++
      else if (outcome === 'failed') counts.failed++
    } catch (error) {
      recordError(error)
      // (one church's trouble, a D1 error say, is not the others')
      console.error(
        '[ActivityDigest] A summary could not be made:',
        (error as { message?: string }).message
      )
      counts.failed++
    }
  }
  return counts
}
