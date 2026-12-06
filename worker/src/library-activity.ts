/**
 * The library's history, as the Worker writes it (docs/LIBRARY_HISTORY.md): one `activity` row for every accepted write of a library song,
 * in the same D1 batch as the write, so no path skips it and a refused write leaves none. The chart's text is not copied: a bundle is in R2
 * under its own hash, immutable and never removed, and an entry's `content_hash` names it.
 */
import { ulid } from '../../src/js/ulid.ts'
import type { D1Db, D1Statement } from './d1.ts'

/** What an entry says happened. Not a list the table checks (a new kind is no migration), so this is where it is kept */
export const ACTIVITY_KINDS = [
  'baseline',
  'import',
  'variant',
  'edit',
  'regenerate',
  'rename',
  'default',
  'delete',
  'restore',
  'revert',
] as const
export type ActivityKind = (typeof ACTIVITY_KINDS)[number]

const BATCH_ID = /^[0-9A-HJKMNP-TV-Z]{26}$/
/** A batch id a device sends, to group the songs of one import: nothing else is accepted (null when it did not send one) */
export function parseBatchId(value: unknown): string | null {
  return typeof value === 'string' && BATCH_ID.test(value) ? value : null
}

/** What a song was before a write, and what it is made by it: the parts the history looks at */
export interface WriteSide {
  title: string
  ccli: string | null
  key: string | null
  licence: string | null
  isDefault: boolean
  variantOf: string | null
  variantLabel: string
  generator: number | null
  contentHash: string | null
}

/** What kind of change a write is, and a small summary of it for the feed (field names and counts, never lyrics) */
export function classifyWrite(
  before: WriteSide | null,
  after: WriteSide
): { kind: ActivityKind; summary: Record<string, unknown> } {
  if (!before) return { kind: after.variantOf ? 'variant' : 'import', summary: {} }
  const fields: string[] = []
  if (before.contentHash !== after.contentHash) fields.push('chart')
  if (before.title !== after.title) fields.push('title')
  if (before.ccli !== after.ccli) fields.push('ccli')
  if (before.key !== after.key) fields.push('key')
  if (before.licence !== after.licence) fields.push('licence')
  if (before.isDefault !== after.isDefault) fields.push('default')
  if (before.variantOf !== after.variantOf || before.variantLabel !== after.variantLabel)
    fields.push('variant')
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

const ENTRY = `INSERT INTO activity (activity_id, library_id, kind, actor_account_id, at, song_uuid, version, content_hash, batch_id, summary)
  SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?`
/** The song is at the version this write gave it (so a write the version guard refused leaves nothing) */
const WHEN_WRITTEN =
  'WHERE EXISTS (SELECT 1 FROM library_songs WHERE library_id = ? AND song_uuid = ? AND version = ? AND modified_at = ?)'

/**
 * The statements to run in the batch, after the song's own write: a baseline entry first when the song has no history yet (the chart as it was
 * just before, so the first edit can be undone), then the entry for this write. Ids are ULIDs made here, in order.
 */
export function activityStatements(db: D1Db, write: SongWrite): D1Statement[] {
  const guard = [write.libraryId, write.songUuid, write.version, write.modifiedAt]
  const statements: D1Statement[] = []
  if (write.before && write.beforeVersion !== null) {
    statements.push(
      db
        .prepare(`${ENTRY} ${WHEN_WRITTEN}
        AND NOT EXISTS (SELECT 1 FROM activity WHERE library_id = ? AND song_uuid = ?)`)
        .bind(
          ulid(),
          write.libraryId,
          'baseline',
          null,
          write.modifiedAt,
          write.songUuid,
          write.beforeVersion,
          write.before.contentHash,
          null,
          '{}',
          ...guard,
          write.libraryId,
          write.songUuid
        )
    )
  }
  const { kind, summary } = write.kind
    ? { kind: write.kind, summary: write.summary ?? {} }
    : classifyWrite(write.before, write.after)
  statements.push(
    db
      .prepare(`${ENTRY} ${WHEN_WRITTEN}`)
      .bind(
        ulid(),
        write.libraryId,
        kind,
        write.actorAccountId,
        write.modifiedAt,
        write.songUuid,
        write.version,
        write.after.contentHash,
        write.batchId,
        JSON.stringify(summary),
        ...guard
      )
  )
  return statements
}
