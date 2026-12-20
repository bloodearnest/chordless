/** Library song bundles: D1 owns the current pointer and version; private R2 holds immutable bytes. */
import { sha256Hex } from '../../src/js/utils/bytes.ts'
import type { D1Db } from './d1.ts'
import type { Env, SongBucket } from './env.ts'
import {
  etagMatches,
  isRecord,
  jsonResponse,
  privateResponse,
  Refusal,
  readJson,
  refusing,
} from './http.ts'
import { authenticate, SESSION_PROVIDER, sessionProvider } from './identity.ts'
import { activityStatements, parseBatchId, type WriteSide } from './library-activity.ts'
import { notifySongShares } from './share-notify.ts'

const PATH =
  /^\/api\/(libraries|teams)\/([A-Za-z0-9_-]{1,64})\/(?:library\/)?songs(?:\/([A-Za-z0-9_-]{1,64})(?:\/(bundle))?)?$/
const MAX_BUNDLE_BYTES = 8 * 1024 * 1024
/** What the detector's result may come to as JSON: a song with a hundred sections is a few KB */
const MAX_DETECTION_CHARS = 32 * 1024
/** What a song's form may come to as JSON: 1.8 KB for the middle song of a real library, 3.8 KB for its largest */
const MAX_FORM_CHARS = 32 * 1024

export const isLibrarySongPath = (path: string) => PATH.test(path)

export interface LibraryAccess {
  library_id: string
  church_id: string | null
  account_id: string | null
  role: string | null
}
export interface SongRow {
  song_uuid: string
  song_id: string
  title: string
  ccli: string | null
  song_key: string | null
  licence: string | null
  is_default: number
  variant_of: string | null
  variant_label: string
  import_source: string | null
  has_score: number | null
  generator: number | null
  detection: string | null
  form: string | null
  content_hash: string | null
  bundle_ref: string | null
  version: number
  modified_at: string
  deleted_at: string | null
}
interface SongMeta {
  songId: string
  title: string
  ccli: string | null
  key: string | null
  licence: string | null
  isDefault: boolean
  variantOf: string | null
  variantLabel: string
  /** Where the chart came from, how it was made, and what the detector found (docs/DERIVED_CHARTS.md): left as they are if not sent */
  importSource?: string | null
  generator?: number | null
  detection?: Record<string, unknown> | null
  /** The song's form (docs/RECONCILE.md, "Storage and sync"): left as it is if not sent, cleared by null */
  form?: Record<string, unknown> | null
}
interface SongBundle {
  format: 1
  chordpro: string
  musicxml: string | null
  /** The ChordPro before the edit that `chordpro` is (present only when it is edited), and the hash of that text then */
  base?: string
  editedFrom?: string
}

export function song(row: SongRow) {
  return {
    songUuid: row.song_uuid,
    songId: row.song_id,
    title: row.title,
    ccli: row.ccli,
    key: row.song_key,
    licence: row.licence,
    isDefault: row.is_default === 1,
    variantOf: row.variant_of,
    variantLabel: row.variant_label,
    importSource: row.import_source,
    hasScore: row.has_score === null ? null : row.has_score === 1,
    generator: row.generator,
    detection:
      row.detection === null ? null : (JSON.parse(row.detection) as Record<string, unknown>),
    form: row.form === null ? null : (JSON.parse(row.form) as Record<string, unknown>),
    contentHash: row.content_hash,
    fileRef: null,
    version: row.version,
    modifiedAt: row.modified_at,
    ...(row.deleted_at ? { deletedAt: row.deleted_at } : {}),
  }
}

/** A song as the history compares it, before and after a write */
export function sideOf(row: SongRow): WriteSide {
  return {
    title: row.title,
    ccli: row.ccli,
    key: row.song_key,
    licence: row.licence,
    isDefault: row.is_default === 1,
    variantOf: row.variant_of,
    variantLabel: row.variant_label,
    generator: row.generator,
    contentHash: row.content_hash,
  }
}

function parseMeta(value: unknown): SongMeta {
  if (
    !isRecord(value) ||
    typeof value.songId !== 'string' ||
    value.songId.length < 1 ||
    value.songId.length > 200 ||
    typeof value.title !== 'string' ||
    value.title.length > 2000 ||
    !(value.ccli === null || typeof value.ccli === 'string') ||
    !(value.key === null || typeof value.key === 'string') ||
    !(value.licence === null || typeof value.licence === 'string') ||
    typeof value.isDefault !== 'boolean' ||
    !(value.variantOf === null || typeof value.variantOf === 'string') ||
    typeof value.variantLabel !== 'string' ||
    value.variantLabel.length > 200 ||
    !(
      value.importSource === undefined ||
      value.importSource === null ||
      (typeof value.importSource === 'string' && /^[a-z][a-z0-9-]{0,31}$/.test(value.importSource))
    ) ||
    !(
      value.generator === undefined ||
      value.generator === null ||
      (Number.isInteger(value.generator) &&
        (value.generator as number) >= 1 &&
        (value.generator as number) <= 9999)
    ) ||
    !(
      value.detection === undefined ||
      value.detection === null ||
      (isRecord(value.detection) && JSON.stringify(value.detection).length <= MAX_DETECTION_CHARS)
    ) ||
    !(
      value.form === undefined ||
      value.form === null ||
      (isRecord(value.form) && JSON.stringify(value.form).length <= MAX_FORM_CHARS)
    )
  )
    throw new Refusal(400, 'Invalid song metadata')
  return value as unknown as SongMeta
}

function parseBundle(value: unknown): SongBundle {
  if (
    !isRecord(value) ||
    value.format !== 1 ||
    typeof value.chordpro !== 'string' ||
    !(value.musicxml === null || typeof value.musicxml === 'string') ||
    !(value.base === undefined || typeof value.base === 'string') ||
    !(
      value.editedFrom === undefined ||
      (typeof value.editedFrom === 'string' &&
        value.editedFrom.length >= 1 &&
        value.editedFrom.length <= 128)
    ) ||
    // (the text before an edit is only there with an edit, and says which text it was)
    (value.base === undefined) !== (value.editedFrom === undefined)
  )
    throw new Refusal(400, 'Invalid song bundle')
  const bundle = value as unknown as SongBundle
  if (new TextEncoder().encode(JSON.stringify(bundle)).byteLength > MAX_BUNDLE_BYTES)
    throw new Refusal(413, 'Song bundle is too large')
  return bundle
}

export function canWrite(access: LibraryAccess): boolean {
  return access.account_id !== null ? true : access.role === 'writer' || access.role === 'admin'
}

async function access(db: D1Db, library: string, account: string): Promise<LibraryAccess | null> {
  return db
    .prepare(`SELECT l.library_id, l.church_id, l.account_id, m.role
    FROM libraries l
    LEFT JOIN churches c ON c.church_id = l.church_id AND c.ended_at IS NULL
    LEFT JOIN church_members m ON m.church_id = l.church_id AND m.account_id = ?
    WHERE l.library_id = ? AND ((l.account_id = ? AND l.church_id IS NULL) OR
      (l.church_id IS NOT NULL AND c.church_id IS NOT NULL AND m.account_id IS NOT NULL))`)
    .bind(account, library, account)
    .first<LibraryAccess>()
}

/** A signed-in account's access to a library, named by its id or by a team of its church: a refusal if it has none */
export async function authorizeLibrary(
  request: Request,
  env: Env,
  scope: string,
  scopeId: string
): Promise<{
  db: D1Db
  bucket: SongBucket
  accountId: string
  libraryId: string
  permitted: LibraryAccess
}> {
  const bucket = env.SONG_BUCKET
  if (!env.DB || !bucket) throw new Refusal(503, 'Song storage is not available')
  const identity = await authenticate(request, [sessionProvider(env)])
  if (!identity || identity.provider !== SESSION_PROVIDER) throw new Refusal(401, 'Sign in first')
  const db = env.DB
  const libraryId =
    scope === 'teams'
      ? (
          await db
            .prepare(`SELECT l.library_id FROM teams t JOIN churches c ON c.church_id = t.church_id
          JOIN libraries l ON l.church_id = c.church_id JOIN church_members m ON m.church_id = c.church_id
          WHERE t.space_id = ? AND c.ended_at IS NULL AND m.account_id = ?`)
            .bind(scopeId, identity.sub)
            .first<{ library_id: string }>()
        )?.library_id
      : scopeId
  if (!libraryId) throw new Refusal(404, 'No such library')
  const permitted = await access(db, libraryId, identity.sub)
  if (!permitted) throw new Refusal(404, 'No such library')
  return { db, bucket, accountId: identity.sub, libraryId, permitted }
}

/** The URL and key are private; every list, read and write rechecks account or church membership. */
export function handleLibrarySongs(request: Request, env: Env): Promise<Response> {
  const answer = refusing(async () => {
    const match = PATH.exec(new URL(request.url).pathname)
    if (!match) throw new Refusal(404, 'Not found')
    const [, scope, scopeId, songId, resource] = match
    const { db, bucket, accountId, libraryId, permitted } = await authorizeLibrary(
      request,
      env,
      scope,
      scopeId
    )
    const identity = { sub: accountId }

    if (!songId && resource === undefined && request.method === 'GET') {
      const rows = await db
        .prepare('SELECT * FROM library_songs WHERE library_id = ? ORDER BY title, song_uuid')
        .bind(libraryId)
        .all<SongRow>()
      // The app asks for this every minute: with its ETag, a library that has not changed is a 304 (and the app has
      // nothing to compare: library-song-sync.ts)
      const data = { songs: rows.results.map(song) }
      const etag = `"${await sha256Hex(JSON.stringify(data))}"`
      const headers = { ETag: etag }
      if (etagMatches(request, etag)) return new Response(null, { status: 304, headers })
      return Response.json(data, { headers })
    }

    if (songId && resource === 'bundle' && request.method === 'GET') {
      const row = await db
        .prepare('SELECT * FROM library_songs WHERE library_id = ? AND song_uuid = ?')
        .bind(libraryId, songId)
        .first<SongRow>()
      if (!row?.bundle_ref) throw new Refusal(404, 'Song content is not available')
      const object = await bucket.get(row.bundle_ref)
      if (!object) throw new Refusal(503, 'Song content is temporarily unavailable')
      let bundle: unknown
      const serialized = await object.text()
      if ((await sha256Hex(serialized)) !== row.content_hash)
        throw new Refusal(503, 'Song content is temporarily unavailable')
      try {
        bundle = JSON.parse(serialized)
      } catch {
        throw new Refusal(503, 'Song content is temporarily unavailable')
      }
      return jsonResponse({ song: song(row), bundle })
    }

    if (songId && resource === undefined && request.method === 'PATCH') {
      if (!canWrite(permitted))
        throw new Refusal(403, 'Only a worship leader or admin can change this library')
      const { deleted, baseVersion } = await readJson(request)
      if (typeof deleted !== 'boolean' || !Number.isInteger(baseVersion) || Number(baseVersion) < 1)
        throw new Refusal(400, 'A song deletion needs a state and a version')
      const current = await db
        .prepare('SELECT * FROM library_songs WHERE library_id = ? AND song_uuid = ?')
        .bind(libraryId, songId)
        .first<SongRow>()
      if (!current) throw new Refusal(404, 'No such song')
      if (Boolean(current.deleted_at) === deleted) return jsonResponse({ song: song(current) })
      if (current.version !== baseVersion) throw new Refusal(409, 'Song changed elsewhere')
      const now = new Date().toISOString()
      // A writer can delete a variant while another active version remains. Recheck that
      // rule and membership in the write, since both can change after the read.
      const updateStatement = db
        .prepare(`UPDATE library_songs AS target
        SET deleted_at = ?, modified_at = ?, version = version + 1,
          is_default = CASE WHEN ? = 0 AND EXISTS (
            SELECT 1 FROM library_songs sibling
            WHERE sibling.library_id = target.library_id AND sibling.song_id = target.song_id
              AND sibling.song_uuid <> target.song_uuid AND sibling.deleted_at IS NULL
              AND sibling.is_default = 1
          ) THEN 0 ELSE is_default END
        WHERE library_id = ? AND song_uuid = ? AND version = ? AND EXISTS (
          SELECT 1 FROM libraries l WHERE l.library_id = target.library_id AND (
            l.account_id = ? OR EXISTS (
              SELECT 1 FROM church_members m JOIN churches c ON c.church_id = m.church_id
              WHERE m.church_id = l.church_id AND c.ended_at IS NULL AND m.account_id = ?
                AND (m.role = 'admin' OR (m.role = 'writer' AND ? = 1 AND EXISTS (
                  SELECT 1 FROM library_songs sibling
                  WHERE sibling.library_id = target.library_id AND sibling.song_id = target.song_id
                    AND sibling.song_uuid <> target.song_uuid AND sibling.deleted_at IS NULL
                )))
            )
          )
        ) RETURNING *`)
        .bind(
          deleted ? now : null,
          now,
          Number(deleted),
          libraryId,
          songId,
          baseVersion,
          accountId,
          accountId,
          Number(deleted)
        )
      // A deletion or restore is a write of the song too, so it is in the history in the same batch
      const [change] = await db.batch([
        updateStatement,
        ...activityStatements(db, {
          libraryId,
          songUuid: songId,
          actorAccountId: accountId,
          before: sideOf(current),
          beforeVersion: current.version,
          after: sideOf(current),
          version: current.version + 1,
          modifiedAt: now,
          batchId: null,
          kind: deleted ? 'delete' : 'restore',
        }),
      ])
      const updated = (change.results[0] as SongRow | undefined) ?? null
      if (!updated) {
        const latest = await db
          .prepare('SELECT version FROM library_songs WHERE library_id = ? AND song_uuid = ?')
          .bind(libraryId, songId)
          .first<{ version: number }>()
        if (latest?.version !== current.version) throw new Refusal(409, 'Song changed elsewhere')
        throw new Refusal(
          403,
          deleted
            ? 'Only an admin can delete the last version of a song'
            : 'Only an admin can restore a song'
        )
      }
      await notifySongShares(env, songId)
      return jsonResponse({ song: song(updated) })
    }

    if (songId && resource === undefined && request.method === 'PUT') {
      if (!canWrite(permitted))
        throw new Refusal(403, 'Only a worship leader or admin can change this library')
      const body = await readJson(request)
      const base = body.baseVersion
      if (!(base === null || (Number.isInteger(base) && (base as number) >= 1)))
        throw new Refusal(400, 'Invalid base version')
      const meta = parseMeta(body.song)
      const batchId = parseBatchId(body.batch)
      const bundle = parseBundle(body.bundle)
      const serialized = JSON.stringify(bundle)
      const hash = await sha256Hex(serialized)
      const now = new Date().toISOString()
      const current = await db
        .prepare('SELECT * FROM library_songs WHERE library_id = ? AND song_uuid = ?')
        .bind(libraryId, songId)
        .first<SongRow>()
      if (current && current.version !== base)
        return jsonResponse({ error: 'Song changed elsewhere', current: song(current) }, 409)
      if (!current && base !== null)
        return jsonResponse({ error: 'Song no longer exists', current: null }, 409)
      // What a chart is, and what was found of it: left as it was where the sender does not say (an older app does not), cleared where
      // it says null; and whether it has a lead sheet is read from its bundle, so it cannot disagree with it
      const importSource =
        meta.importSource === undefined ? (current?.import_source ?? null) : meta.importSource
      const generator = meta.generator === undefined ? (current?.generator ?? null) : meta.generator
      const detection =
        meta.detection === undefined
          ? (current?.detection ?? null)
          : meta.detection === null
            ? null
            : JSON.stringify(meta.detection)
      const form =
        meta.form === undefined
          ? (current?.form ?? null)
          : meta.form === null
            ? null
            : JSON.stringify(meta.form)
      const hasScore = bundle.musicxml === null ? 0 : 1
      // A chart that is in a church's library already, under another id, is not added again: the one that is there is told back, and
      // the sender takes it in place of its own (docs/CENTRAL_STORAGE.md, step 8: two teams' libraries become one). A person's own
      // library keeps what it is given
      const deleted = base === null && body.deleted === true
      const church = permitted.account_id === null && !deleted
      const twinOf = () =>
        db
          .prepare(
            'SELECT * FROM library_songs WHERE library_id = ? AND content_hash = ? AND song_uuid <> ? AND deleted_at IS NULL ORDER BY modified_at, song_uuid LIMIT 1'
          )
          .bind(libraryId, hash, songId)
          .first<SongRow>()
      if (!current && church) {
        const twin = await twinOf()
        if (twin) return jsonResponse({ song: song(twin), mergedInto: twin.song_uuid }, 200)
      }
      const sameMetadata =
        current &&
        current.song_id === meta.songId &&
        current.title === meta.title &&
        current.ccli === meta.ccli &&
        current.song_key === meta.key &&
        current.licence === meta.licence &&
        current.is_default === (meta.isDefault ? 1 : 0) &&
        current.variant_of === meta.variantOf &&
        current.variant_label === meta.variantLabel &&
        current.import_source === importSource &&
        current.has_score === hasScore &&
        current.generator === generator &&
        current.detection === detection &&
        current.form === form
      if (current && sameMetadata && current.content_hash === hash)
        return jsonResponse({ song: song(current) }, 200)
      const key =
        current?.content_hash === hash && current.bundle_ref
          ? current.bundle_ref
          : `library/${libraryId}/songs/${songId}/${hash}.json`
      if (current?.content_hash !== hash || !current.bundle_ref) {
        await bucket.put(key, serialized, {
          httpMetadata: { contentType: 'application/json; charset=utf-8' },
        })
      }
      const role =
        permitted.account_id !== null
          ? 'l.account_id = ?'
          : "EXISTS (SELECT 1 FROM church_members m JOIN churches c ON c.church_id = m.church_id WHERE m.church_id = l.church_id AND m.account_id = ? AND m.role IN ('writer','admin') AND c.ended_at IS NULL)"
      const auth = permitted.account_id !== null ? [identity.sub] : [identity.sub]
      const songWrite = current
        ? db
            .prepare(`UPDATE library_songs SET song_id = ?, title = ?, ccli = ?, song_key = ?, licence = ?, is_default = ?, variant_of = ?, variant_label = ?, import_source = ?, has_score = ?, generator = ?, detection = ?, form = ?, content_hash = ?, bundle_ref = ?, version = version + 1, modified_at = ?
            WHERE library_id = ? AND song_uuid = ? AND version = ? AND EXISTS (SELECT 1 FROM libraries l WHERE l.library_id = library_songs.library_id AND ${role})`)
            .bind(
              meta.songId,
              meta.title,
              meta.ccli,
              meta.key,
              meta.licence,
              meta.isDefault ? 1 : 0,
              meta.variantOf,
              meta.variantLabel,
              importSource,
              hasScore,
              generator,
              detection,
              form,
              hash,
              key,
              now,
              libraryId,
              songId,
              base,
              ...auth
            )
        : db
            .prepare(`INSERT INTO library_songs (library_id, song_uuid, song_id, title, ccli, song_key, licence, is_default, variant_of, variant_label, import_source, has_score, generator, detection, form, content_hash, bundle_ref, version, modified_at, deleted_at)
            SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ? WHERE EXISTS (SELECT 1 FROM libraries l WHERE l.library_id = ? AND ${role})
            AND (? = 0 OR NOT EXISTS (SELECT 1 FROM library_songs t WHERE t.library_id = ? AND t.content_hash = ? AND t.song_uuid <> ? AND t.deleted_at IS NULL))`)
            .bind(
              libraryId,
              songId,
              meta.songId,
              meta.title,
              meta.ccli,
              meta.key,
              meta.licence,
              meta.isDefault ? 1 : 0,
              meta.variantOf,
              meta.variantLabel,
              importSource,
              hasScore,
              generator,
              detection,
              form,
              hash,
              key,
              now,
              deleted ? now : null,
              libraryId,
              ...auth,
              church ? 1 : 0,
              libraryId,
              hash,
              songId
            )
      // The history is written in the same batch (docs/LIBRARY_HISTORY.md): an entry is only made where this write took, so a refused one leaves none
      const [result] = await db.batch([
        songWrite,
        ...activityStatements(db, {
          libraryId,
          songUuid: songId,
          actorAccountId: accountId,
          before: current ? sideOf(current) : null,
          beforeVersion: current?.version ?? null,
          after: {
            title: meta.title,
            ccli: meta.ccli,
            key: meta.key,
            licence: meta.licence,
            isDefault: meta.isDefault,
            variantOf: meta.variantOf,
            variantLabel: meta.variantLabel,
            generator,
            contentHash: hash,
          },
          version: current ? current.version + 1 : 1,
          modifiedAt: now,
          batchId,
        }),
      ])
      if (!result.meta.changes) {
        const fresh = await db
          .prepare('SELECT * FROM library_songs WHERE library_id = ? AND song_uuid = ?')
          .bind(libraryId, songId)
          .first<SongRow>()
        if (fresh)
          return jsonResponse({ error: 'Song changed elsewhere', current: song(fresh) }, 409)
        // (another sender put the same chart there between the look and the write)
        const twin = church ? await twinOf() : null
        if (twin) return jsonResponse({ song: song(twin), mergedInto: twin.song_uuid }, 200)
        throw new Refusal(403, 'Access changed')
      }
      const saved = await db
        .prepare('SELECT * FROM library_songs WHERE library_id = ? AND song_uuid = ?')
        .bind(libraryId, songId)
        .first<SongRow>()
      /* v8 ignore next -- a successful conditional D1 write must be readable in the same database */
      if (!saved) throw new Refusal(503, 'Song could not be saved')
      await notifySongShares(env, songId)
      return jsonResponse({ song: song(saved) }, current ? 200 : 201)
    }
    throw new Refusal(404, 'Not found')
  })
  return answer.then(response => privateResponse(response, 'private, no-store'))
}
