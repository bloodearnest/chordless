/**
 * The library's history, as the Worker writes it (docs/LIBRARY_HISTORY.md): one `activity` row for every accepted write of a library song,
 * in the same D1 batch as the write, so no path skips it and a refused write leaves none. The chart's text is not copied: a bundle is in R2
 * under its own hash, immutable and never removed, and an entry's `content_hash` names it.
 */
import { ulid } from '../../src/js/ulid.ts'
import type { D1Db, D1Statement } from './d1.ts'
import { insertInto, query, type Sql, sql } from './sql.ts'

/** What an entry says happened. Not a list the table checks (a new kind is no migration), so this is where it is kept */
export const ACTIVITY_KINDS = [
  'baseline',
  'import',
  'version',
  'edit',
  'regenerate',
  'rename',
  'default',
  'delete',
  'restore',
  'revert',
  // (about the church's people, not a song: docs/LIBRARY_HISTORY.md, slice 5)
  'invited',
  'joined',
  'removed',
  'left',
] as const
export type ActivityKind = (typeof ACTIVITY_KINDS)[number]

export const ENTRY_ID = /^[0-9A-HJKMNP-TV-Z]{26}$/
/** A batch id a device sends, to group the songs of one import: nothing else is accepted (null when it did not send one) */
export function parseBatchId(value: unknown): string | null {
  return typeof value === 'string' && ENTRY_ID.test(value) ? value : null
}

/** What a song was before a write, and what it is made by it: the parts the history looks at */
export interface WriteSide {
  title: string
  ccli: string | null
  key: string | null
  licence: string | null
  isDefault: boolean
  versionOf: string | null
  versionLabel: string
  generator: number | null
  contentHash: string | null
}

/** What kind of change a write is, and a small summary of it for the feed (field names and counts, never lyrics) */
export function classifyWrite(
  before: WriteSide | null,
  after: WriteSide
): { kind: ActivityKind; summary: Record<string, unknown> } {
  if (!before) return { kind: after.versionOf ? 'version' : 'import', summary: {} }
  const fields: string[] = []
  if (before.contentHash !== after.contentHash) fields.push('chart')
  if (before.title !== after.title) fields.push('title')
  if (before.ccli !== after.ccli) fields.push('ccli')
  if (before.key !== after.key) fields.push('key')
  if (before.licence !== after.licence) fields.push('licence')
  if (before.isDefault !== after.isDefault) fields.push('default')
  if (before.versionOf !== after.versionOf || before.versionLabel !== after.versionLabel)
    fields.push('version')
  const summary: Record<string, unknown> = { fields }
  if (before.title !== after.title) summary.title = { from: before.title, to: after.title }
  const chart = fields.includes('chart')
  if (chart && before.generator !== after.generator) return { kind: 'regenerate', summary }
  if (chart) return { kind: 'edit', summary }
  if (fields.length === 1 && fields[0] === 'default') return { kind: 'default', summary }
  if (fields.length === 1 && fields[0] === 'title') return { kind: 'rename', summary }
  return { kind: 'edit', summary }
}

export interface SongWrite {
  libraryId: string
  songUuid: string
  actorAccountId: string
  /** The song as it was (null for a new one), and the version and time its write gives it */
  before: WriteSide | null
  beforeVersion: number | null
  after: WriteSide
  version: number
  modifiedAt: string
  batchId: string | null
  /** Set where the write is not an edit of the song's fields: a deletion, a restore of the song, a revert of its chart (docs/LIBRARY_HISTORY.md) */
  kind?: 'delete' | 'restore' | 'revert'
  /** What the entry says of it, where `kind` is set (a revert names the entry it put back) */
  summary?: Record<string, unknown>
}

// Two writers can target the same version in the same millisecond. The winner
// records its entry in its own atomic batch, so a later batch must also check
// that this version has no entry before claiming it.
const whenWritten = ({ libraryId, songUuid, version, modifiedAt }: SongWrite): Sql =>
  sql`EXISTS (
    SELECT 1 FROM library_songs s
    WHERE s.library_id = ${libraryId} AND s.song_uuid = ${songUuid} AND s.version = ${version} AND s.modified_at = ${modifiedAt}
      AND NOT EXISTS (SELECT 1 FROM activity a
        WHERE a.library_id = s.library_id AND a.song_uuid = s.song_uuid AND a.version = s.version)
  )`

/**
 * The statements to run in the batch, after the song's own write: a baseline entry first when the song has no history yet (the chart as it was
 * just before, so the first edit can be undone), then the entry for this write. Ids are ULIDs made here, in order.
 */
export function songActivity(db: D1Db, write: SongWrite) {
  const about = {
    library_id: write.libraryId,
    at: write.modifiedAt,
    song_uuid: write.songUuid,
  }
  const statements: D1Statement[] = []
  if (write.before && write.beforeVersion !== null) {
    statements.push(
      query(
        db,
        insertInto(
          'activity',
          {
            ...about,
            activity_id: ulid(),
            kind: 'baseline',
            actor_account_id: null,
            version: write.beforeVersion,
            content_hash: write.before.contentHash,
            batch_id: null,
            summary: '{}',
          },
          sql`${whenWritten(write)}
            AND NOT EXISTS (SELECT 1 FROM activity WHERE library_id = ${write.libraryId} AND song_uuid = ${write.songUuid})`
        )
      )
    )
  }
  const { kind, summary } = write.kind
    ? { kind: write.kind, summary: write.summary ?? {} }
    : classifyWrite(write.before, write.after)
  const activityId = ulid()
  statements.push(
    query(
      db,
      insertInto(
        'activity',
        {
          ...about,
          activity_id: activityId,
          kind,
          actor_account_id: write.actorAccountId,
          version: write.version,
          content_hash: write.after.contentHash,
          batch_id: write.batchId,
          summary: JSON.stringify(summary),
        },
        whenWritten(write)
      )
    )
  )
  return { activityId, statements }
}

/** What a church's own entries are: about its people, with no song */
export type PeopleKind = 'invited' | 'joined' | 'removed' | 'left'

/** How long an invited address stays in the entry, in days: after that the entry says someone was invited, and not who */
export const INVITE_ADDRESS_DAYS = 30

/**
 * An entry about the church's people, to go in the same batch as the change it records, and made only where `guard`
 * holds, so that a change that did not take leaves none. The person it is about is `subject` (null for an invitation, whose
 * person has no account yet); what is kept of them is that, the role, and, for an invitation, the address (see `INVITE_ADDRESS_DAYS`).
 */
export function peopleEntry(
  db: D1Db,
  entry: {
    church: string
    kind: PeopleKind
    actor: string
    subject: string | null
    summary: Record<string, unknown>
    at: string
  },
  guard: Sql
): D1Statement {
  return query(
    db,
    insertInto(
      'activity',
      {
        activity_id: ulid(),
        church_id: entry.church,
        kind: entry.kind,
        actor_account_id: entry.actor,
        subject_account_id: entry.subject,
        at: entry.at,
        summary: JSON.stringify(entry.summary),
      },
      guard
    )
  )
}

/** The daily run takes the address out of invitations older than `INVITE_ADDRESS_DAYS`; how many it blanked */
export async function blankOldInviteAddresses(db: D1Db, now: Date = new Date()): Promise<number> {
  const before = new Date(now.getTime() - INVITE_ADDRESS_DAYS * 24 * 60 * 60 * 1000).toISOString()
  const result = await query(
    db,
    sql`UPDATE activity SET summary = json_remove(summary, '$.email')
      WHERE kind = 'invited' AND at < ${before} AND json_extract(summary, '$.email') IS NOT NULL`
  ).run()
  return result.meta.changes
}
