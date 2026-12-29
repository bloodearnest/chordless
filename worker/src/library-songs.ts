/** Library song bundles: D1 owns the current pointer and version; private R2 holds immutable bytes. */
import { dataVersionOf } from '../../src/js/data-version.ts'
import { unknownIn } from '../../src/js/unknown-fields.ts'
import { sha256Hex } from '../../src/js/utils/bytes.ts'
import type { D1Db } from './d1.ts'
import type { Env, SongBucket } from './env.ts'
import { conditionalJson, isRecord, jsonResponse, limitedJson, Refusal, readJson } from './http.ts'
import { requireSession } from './identity.ts'
import { toKeep, withKept } from './kept-fields.ts'
import { parseBatchId, songActivity, type WriteSide } from './library-activity.ts'
import { mayLeaveOut, putBack } from './put-back.ts'
import { notifySongShares } from './share-notify.ts'
import { bundle as bundleSchema, metadata } from './song-contract.ts'

const MAX_BUNDLE_BYTES = 8 * 1024 * 1024
/** What the detector's result may come to as JSON: a song with a hundred sections is a few KB */
const MAX_DETECTION_BYTES = 32 * 1024
/** What a song's form may come to as JSON: 1.8 KB for the middle song of a real library, 3.8 KB for its largest */
const MAX_FORM_BYTES = 32 * 1024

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
  /** What a newer app says of it that there is no column for (kept-fields.ts) */
  unknown: string | null
  content_hash: string | null
  bundle_ref: string | null
  version: number
  modified_at: string
  deleted_at: string | null
}
export function song(row: SongRow) {
  const known = {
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
  return withKept(known, row.unknown)
}

/** What a sender may say of a song that has a place of its own: its details, and what the Worker says of it, which is not taken from anyone */
const KNOWN_DETAILS = {
  ...(Object.fromEntries(Object.keys(metadata.shape).map(name => [name, true])) as Record<
    string,
    true
  >),
  songUuid: true,
  hasScore: true,
  contentHash: true,
  fileRef: true,
  version: true,
  modifiedAt: true,
  deletedAt: true,
} as const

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

// Bound these open-ended records before Zod copies their keys. Keep the exact JSON
// for comparison and storage, including fields the Worker does not interpret.
function storedRecord(value: unknown, limit: number) {
  if (value === undefined || value === null) return value
  if (!isRecord(value)) throw new Refusal(400, 'Invalid song metadata')
  const serialized = limitedJson(value, limit)
  if (serialized === null) throw new Refusal(400, 'Invalid song metadata')
  return serialized
}

function parseMeta(value: unknown) {
  if (!isRecord(value)) throw new Refusal(400, 'Invalid song metadata')
  const detection = storedRecord(value.detection, MAX_DETECTION_BYTES)
  const form = storedRecord(value.form, MAX_FORM_BYTES)
  const parsed = metadata.safeParse(value)
  if (!parsed.success) throw new Refusal(400, 'Invalid song metadata')
  return { ...parsed.data, detection, form, beside: unknownIn(value, KNOWN_DETAILS) }
}

function parseBundle(value: unknown) {
  const parsed = bundleSchema.safeParse(value)
  if (
    !parsed.success ||
    (parsed.data.base === undefined) !== (parsed.data.editedFrom === undefined)
  )
    throw new Refusal(400, 'Invalid song bundle')
  // Hash and store the original field order and any fields added by newer clients.
  const serialized = limitedJson(value, MAX_BUNDLE_BYTES)
  if (serialized === null) throw new Refusal(413, 'Song bundle is too large')
  return { serialized, hasScore: parsed.data.musicxml === null ? 0 : 1 }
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
  const identity = await requireSession(request, env)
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

export type Authorized = Awaited<ReturnType<typeof authorizeLibrary>>

export async function listSongs({ db, libraryId }: Authorized, request: Request) {
  const rows = await db
    .prepare('SELECT * FROM library_songs WHERE library_id = ? ORDER BY title, song_uuid')
    .bind(libraryId)
    .all<SongRow>()
  // The app asks for this every minute: with its ETag, a library that has not changed is a 304 (and the app has
  // nothing to compare: library-song-sync.ts)
  const data = { songs: rows.results.map(song) }
  return conditionalJson(request, data, 'private, no-store')
}

/**
 * Who added each song and when: its first history entry, if that is of its first version. A song that is older than the history starts
 * with a `baseline`, whose own time is not when it was added: if it names someone it says who, and when if its summary has that
 * (`addedAt`, docs/LIBRARY_HISTORY.md), and it is left out if not. Apart from the list of songs, whose shape apps that are out already
 * hold to (docs/API.md)
 */
export async function listSongCreators({ db, libraryId }: Authorized) {
  // (one row of the `activity_song` index is read for each song)
  const rows = await db
    .prepare(`SELECT s.song_uuid AS songUuid, CASE WHEN a.kind = 'baseline' THEN json_extract(a.summary, '$.addedAt') ELSE a.at END AS at, p.name AS by FROM library_songs s
      JOIN activity a ON a.activity_id = (SELECT x.activity_id FROM activity x
        WHERE x.library_id = s.library_id AND x.song_uuid = s.song_uuid ORDER BY x.activity_id LIMIT 1)
        AND CASE WHEN a.kind = 'baseline' THEN a.actor_account_id IS NOT NULL ELSE a.version = 1 END
      LEFT JOIN accounts p ON p.account_id = a.actor_account_id
      WHERE s.library_id = ? AND s.deleted_at IS NULL ORDER BY s.song_uuid`)
    .bind(libraryId)
    .all<{ songUuid: string; at: string | null; by: string | null }>()
  return Response.json({ creators: rows.results })
}

/** A song's bundle as it is stored */
async function storedBundle(
  bucket: SongBucket,
  ref: string,
  hash: string | null
): Promise<unknown> {
  const serialized = await (await bucket.get(ref))?.text()
  if (serialized === undefined || (await sha256Hex(serialized)) !== hash)
    throw new Refusal(503, 'Song content is temporarily unavailable')
  return JSON.parse(serialized)
}

/** A bundle that was sent, with what its app is too old to know as it is in the library (put-back.ts) */
async function withLeftOut(
  bucket: SongBucket,
  current: SongRow,
  sent: unknown,
  parsed: ReturnType<typeof parseBundle>,
  request: Request
) {
  const known = dataVersionOf(request.headers)
  // (a song that has no content yet has nothing to leave out)
  if (!current.bundle_ref || !mayLeaveOut('song', known)) return parsed
  const stored = await storedBundle(bucket, current.bundle_ref, current.content_hash)
  const whole = putBack('song', stored, sent, known)
  return whole === sent ? parsed : parseBundle(whole)
}

export async function readSongBundle({ db, bucket, libraryId }: Authorized, songId: string) {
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

export async function changeSongState(
  { db, accountId, libraryId, permitted }: Authorized,
  songId: string,
  request: Request,
  env: Env
) {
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
    ...songActivity(db, {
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
    }).statements,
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

export async function putSong(
  { db, bucket, accountId, libraryId, permitted }: Authorized,
  songId: string,
  request: Request,
  env: Env
) {
  if (!canWrite(permitted))
    throw new Refusal(403, 'Only a worship leader or admin can change this library')
  const body = await readJson(request)
  const base = body.baseVersion
  if (!(base === null || (Number.isInteger(base) && (base as number) >= 1)))
    throw new Refusal(400, 'Invalid base version')
  const meta = parseMeta(body.song)
  const batchId = parseBatchId(body.batch)
  const parsedBundle = parseBundle(body.bundle)
  const sentHash = await sha256Hex(parsedBundle.serialized)
  const now = new Date().toISOString()
  const current = await db
    .prepare('SELECT * FROM library_songs WHERE library_id = ? AND song_uuid = ?')
    .bind(libraryId, songId)
    .first<SongRow>()
  if (current && current.version !== base)
    return jsonResponse({ error: 'Song changed elsewhere', current: song(current) }, 409)
  if (!current && base !== null)
    return jsonResponse({ error: 'Song no longer exists', current: null }, 409)
  const { serialized, hasScore } = current
    ? await withLeftOut(bucket, current, body.bundle, parsedBundle, request)
    : parsedBundle
  const hash = serialized === parsedBundle.serialized ? sentHash : await sha256Hex(serialized)
  /**
   * The song as its sender is told it. Where something was put back, it is told the hash of what it sent, which is what it has: its next sync
   * takes the whole song as the library's own change. (Told the other, it would take its own copy for one that was edited there.)
   */
  const asSent = (row: SongRow) => ({
    ...song(row),
    ...(hash === sentHash ? {} : { contentHash: sentHash }),
  })
  // What a chart is, and what was found of it: left as it was where the sender does not say (an older app does not), cleared where
  // it says null.
  const importSource =
    meta.importSource === undefined ? (current?.import_source ?? null) : meta.importSource
  const generator = meta.generator === undefined ? (current?.generator ?? null) : meta.generator
  const detection = meta.detection === undefined ? (current?.detection ?? null) : meta.detection
  const form = meta.form === undefined ? (current?.form ?? null) : meta.form
  const there = current?.unknown ?? null
  const kept = meta.beside ? toKeep(meta.beside, there) : there
  if (kept === undefined) throw new Refusal(400, 'Invalid song metadata')
  // A chart that is in a church's library already, under another id, is not added again: the one that is there is told back, and
  // the sender takes it in place of its own (docs/CENTRAL_STORAGE.md: two teams' libraries become one). A person's own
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
    current.form === form &&
    current.unknown === kept
  if (current && sameMetadata && current.content_hash === hash)
    return jsonResponse({ song: asSent(current) }, 200)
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
  const songWrite = current
    ? db
        .prepare(`UPDATE library_songs SET song_id = ?, title = ?, ccli = ?, song_key = ?, licence = ?, is_default = ?, variant_of = ?, variant_label = ?, import_source = ?, has_score = ?, generator = ?, detection = ?, form = ?, unknown = ?, content_hash = ?, bundle_ref = ?, version = version + 1, modified_at = ?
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
          kept,
          hash,
          key,
          now,
          libraryId,
          songId,
          base,
          accountId
        )
    : db
        .prepare(`INSERT INTO library_songs (library_id, song_uuid, song_id, title, ccli, song_key, licence, is_default, variant_of, variant_label, import_source, has_score, generator, detection, form, unknown, content_hash, bundle_ref, version, modified_at, deleted_at)
            SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ? WHERE EXISTS (SELECT 1 FROM libraries l WHERE l.library_id = ? AND ${role})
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
          kept,
          hash,
          key,
          now,
          deleted ? now : null,
          libraryId,
          accountId,
          church ? 1 : 0,
          libraryId,
          hash,
          songId
        )
  // The history is written in the same batch (docs/LIBRARY_HISTORY.md): an entry is only made where this write took, so a refused one leaves none
  const [result] = await db.batch([
    songWrite,
    ...songActivity(db, {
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
    }).statements,
  ])
  if (!result.meta.changes) {
    const fresh = await db
      .prepare('SELECT * FROM library_songs WHERE library_id = ? AND song_uuid = ?')
      .bind(libraryId, songId)
      .first<SongRow>()
    if (fresh) return jsonResponse({ error: 'Song changed elsewhere', current: song(fresh) }, 409)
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
  return jsonResponse({ song: asSent(saved) }, current ? 200 : 201)
}
