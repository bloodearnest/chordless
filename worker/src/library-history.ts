/**
 * A song's history, read and restored (docs/LIBRARY_HISTORY.md, slice 2). Every member of the library reads it; only a church admin, or the
 * owner of a Personal library, restores. A restore is a new write of the song (kind `revert`, naming the entry it put back), so it is itself
 * in the history, and the chart as it was stays there to be put back again.
 *
 *   GET  …/songs/<song>/history                    the entries, newest first
 *   GET  …/songs/<song>/history/<entry>            the chart's text as that entry left it
 *   POST …/songs/<song>/history/<entry>/restore    {baseVersion, keepAsVariant?: {label}}
 */
import { sha256Hex } from '../../src/js/utils/bytes.ts'
import type { Env } from './env.ts'
import { isRecord, jsonResponse, privateResponse, Refusal, readJson, refusing } from './http.ts'
import { activityStatements } from './library-activity.ts'
import { authorizeLibrary, type SongRow, sideOf, song } from './library-songs.ts'
import { notifySongShares } from './share-notify.ts'

const PATH =
  /^\/api\/(libraries|teams)\/([A-Za-z0-9_-]{1,64})\/(?:library\/)?songs\/([A-Za-z0-9_-]{1,64})\/history(?:\/([0-9A-HJKMNP-TV-Z]{26})(?:\/(restore))?)?$/
/** The most entries one answer lists: a song's history is a few dozen, so this is a limit and not a page */
const LIMIT = 200

export const isLibraryHistoryPath = (path: string) => PATH.test(path)

interface EntryRow {
  id: string
  kind: string
  at: string
  version: number | null
  hash: string | null
  batch: string | null
  summary: string
  actorId: string | null
  actorName: string | null
}

/** Kinds that always left the chart different from what it was before, and so can be compared and put back */
const CHART_KINDS = new Set(['import', 'baseline', 'variant', 'regenerate', 'revert'])

function entry(row: EntryRow, me: string) {
  const summary = JSON.parse(row.summary) as { fields?: unknown }
  const changedChart =
    row.hash !== null &&
    (CHART_KINDS.has(row.kind) ||
      (Array.isArray(summary.fields) && summary.fields.includes('chart')))
  return {
    id: row.id,
    kind: row.kind,
    at: row.at,
    version: row.version,
    batch: row.batch,
    summary,
    changedChart,
    // (which entry the song is at now: the newest whose chart is the song's)
    contentHash: row.hash,
    // (a name as the church's people list shows it: none where the person has not given one, and none once they are gone)
    actor: row.actorId === null ? null : { name: row.actorName, me: row.actorId === me },
  }
}

const bundleKey = (library: string, songUuid: string, hash: string) =>
  `library/${library}/songs/${songUuid}/${hash}.json`

export function handleLibraryHistory(request: Request, env: Env): Promise<Response> {
  const answer = refusing(async () => {
    const match = PATH.exec(new URL(request.url).pathname)
    /* v8 ignore next -- the router matched the path before this was called */
    if (!match) throw new Refusal(404, 'Not found')
    const [, scope, scopeId, songUuid, entryId, action] = match
    const { db, bucket, accountId, libraryId, permitted } = await authorizeLibrary(
      request,
      env,
      scope,
      scopeId
    )
    const current = await db
      .prepare('SELECT * FROM library_songs WHERE library_id = ? AND song_uuid = ?')
      .bind(libraryId, songUuid)
      .first<SongRow>()
    if (!current) throw new Refusal(404, 'No such song')
    const mayRestore = permitted.account_id !== null || permitted.role === 'admin'

    if (!entryId && request.method === 'GET') {
      const rows = await db
        .prepare(`SELECT a.activity_id AS id, a.kind, a.at, a.version, a.content_hash AS hash, a.batch_id AS batch, a.summary,
          a.actor_account_id AS actorId, p.name AS actorName
          FROM activity a LEFT JOIN accounts p ON p.account_id = a.actor_account_id
          WHERE a.library_id = ? AND a.song_uuid = ? ORDER BY a.activity_id DESC LIMIT ${LIMIT}`)
        .bind(libraryId, songUuid)
        .all<EntryRow>()
      return jsonResponse({
        song: song(current),
        mayRestore,
        entries: rows.results.map(row => entry(row, accountId)),
      })
    }

    const found = entryId
      ? await db
          .prepare(
            'SELECT activity_id AS id, content_hash AS hash FROM activity WHERE activity_id = ? AND library_id = ? AND song_uuid = ?'
          )
          .bind(entryId, libraryId, songUuid)
          .first<{ id: string; hash: string | null }>()
      : null
    if (entryId && !found) throw new Refusal(404, 'No such entry')

    /** The chart as an entry left it: read from its immutable bundle, which must still be what its hash says */
    const chartOf = async (hash: string) => {
      const object = await bucket.get(bundleKey(libraryId, songUuid, hash))
      const serialized = await object?.text()
      if (serialized === undefined || (await sha256Hex(serialized)) !== hash)
        throw new Refusal(503, 'That version is temporarily unavailable')
      const bundle = JSON.parse(serialized) as { chordpro: string; musicxml: string | null }
      return { serialized, bundle }
    }

    if (found && !action && request.method === 'GET') {
      if (!found.hash) throw new Refusal(404, 'That entry has no chart')
      const { bundle } = await chartOf(found.hash)
      return jsonResponse({ id: found.id, chordpro: bundle.chordpro })
    }

    if (found && action === 'restore' && request.method === 'POST') {
      if (!mayRestore) throw new Refusal(403, 'Only an admin can restore a version')
      if (!found.hash) throw new Refusal(400, 'That entry has no chart to restore')
      const body = await readJson(request)
      const base = body.baseVersion
      if (!(Number.isInteger(base) && (base as number) >= 1))
        throw new Refusal(400, 'Invalid base version')
      const keep = body.keepAsVariant
      if (
        keep !== undefined &&
        !(
          isRecord(keep) &&
          typeof keep.label === 'string' &&
          keep.label.trim().length >= 1 &&
          keep.label.length <= 200
        )
      )
        throw new Refusal(400, 'A kept variant needs a name')
      if (current.version !== base)
        return jsonResponse({ error: 'Song changed elsewhere', current: song(current) }, 409)
      if (found.hash === current.content_hash) return jsonResponse({ song: song(current) })
      const previous = await chartOf(found.hash)
      const now = new Date().toISOString()

      // The chart as it is now, kept as a variant of the song (or of the default it is a variant of), if asked: its own R2 object, so no
      // variant's bundle is another's
      const variantUuid = keep ? crypto.randomUUID() : null
      if (variantUuid && current.content_hash) {
        const here = await bucket.get(current.bundle_ref ?? '')
        const text = await here?.text()
        if (text === undefined || (await sha256Hex(text)) !== current.content_hash)
          throw new Refusal(503, 'The current version is temporarily unavailable')
        await bucket.put(bundleKey(libraryId, variantUuid, current.content_hash), text, {
          httpMetadata: { contentType: 'application/json; charset=utf-8' },
        })
      }

      const restore = db
        .prepare(`UPDATE library_songs SET content_hash = ?, bundle_ref = ?, has_score = ?, detection = NULL, version = version + 1, modified_at = ?
        WHERE library_id = ? AND song_uuid = ? AND version = ? AND EXISTS (SELECT 1 FROM libraries l WHERE l.library_id = library_songs.library_id
          AND (l.account_id = ? OR EXISTS (SELECT 1 FROM church_members m JOIN churches c ON c.church_id = m.church_id
            WHERE m.church_id = l.church_id AND m.account_id = ? AND m.role = 'admin' AND c.ended_at IS NULL)))`)
        .bind(
          found.hash,
          bundleKey(libraryId, songUuid, found.hash),
          previous.bundle.musicxml === null ? 0 : 1,
          now,
          libraryId,
          songUuid,
          base,
          accountId,
          accountId
        )
      const statements = [
        restore,
        ...activityStatements(db, {
          libraryId,
          songUuid,
          actorAccountId: accountId,
          before: sideOf(current),
          beforeVersion: current.version,
          after: { ...sideOf(current), contentHash: found.hash },
          version: current.version + 1,
          modifiedAt: now,
          batchId: null,
          kind: 'revert',
          summary: { of: found.id, ...(variantUuid ? { keptAs: variantUuid } : {}) },
        }),
      ]
      if (keep && variantUuid) {
        const label = (keep.label as string).trim()
        const after = {
          ...sideOf(current),
          isDefault: false,
          variantOf: current.variant_of ?? current.song_uuid,
          variantLabel: label,
        }
        statements.push(
          db
            .prepare(`INSERT INTO library_songs (library_id, song_uuid, song_id, title, ccli, song_key, licence, is_default, variant_of, variant_label, import_source, has_score, generator, detection, form, content_hash, bundle_ref, version, modified_at)
            SELECT ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?
            WHERE EXISTS (SELECT 1 FROM library_songs WHERE library_id = ? AND song_uuid = ? AND version = ? AND modified_at = ?)`)
            .bind(
              libraryId,
              variantUuid,
              current.song_id,
              current.title,
              current.ccli,
              current.song_key,
              current.licence,
              after.variantOf,
              label,
              current.import_source,
              current.has_score,
              current.generator,
              current.detection,
              // (the version kept as a variant keeps its form: it describes this content. The song reverted keeps its own,
              // which says what it was worked out from, and so is worked out again as stale, keeping what a person decided)
              current.form,
              current.content_hash,
              current.content_hash ? bundleKey(libraryId, variantUuid, current.content_hash) : null,
              now,
              libraryId,
              songUuid,
              current.version + 1,
              now
            ),
          ...activityStatements(db, {
            libraryId,
            songUuid: variantUuid,
            actorAccountId: accountId,
            before: null,
            beforeVersion: null,
            after,
            version: 1,
            modifiedAt: now,
            batchId: null,
          })
        )
      }
      const [result] = await db.batch(statements)
      if (!result.meta.changes) {
        const fresh = await db
          .prepare('SELECT * FROM library_songs WHERE library_id = ? AND song_uuid = ?')
          .bind(libraryId, songUuid)
          .first<SongRow>()
        if (fresh && fresh.version !== base)
          return jsonResponse({ error: 'Song changed elsewhere', current: song(fresh) }, 409)
        throw new Refusal(403, 'Access changed')
      }
      const saved = await db
        .prepare('SELECT * FROM library_songs WHERE library_id = ? AND song_uuid = ?')
        .bind(libraryId, songUuid)
        .first<SongRow>()
      const kept = variantUuid
        ? await db
            .prepare('SELECT * FROM library_songs WHERE library_id = ? AND song_uuid = ?')
            .bind(libraryId, variantUuid)
            .first<SongRow>()
        : null
      /* v8 ignore next -- a successful conditional D1 write must be readable in the same database */
      if (!saved) throw new Refusal(503, 'Song could not be saved')
      // (a link to a setlist shows the song as it is now)
      await notifySongShares(env, songUuid)
      return jsonResponse({ song: song(saved), ...(kept ? { variant: song(kept) } : {}) })
    }
    throw new Refusal(404, 'Not found')
  })
  return answer.then(response => privateResponse(response, 'private, no-store'))
}
