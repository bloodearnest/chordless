/**
 * The songs waiting to be imported (docs/IMPORT_WIZARD.md, "The queue"): what has arrived for a person, and is in no library until they
 * save it. A row each in D1 (`account_song_imports`), and the files in R2 under the account. They are the person's own: every call is
 * for the signed-in account's, whichever device it is from, and another account's is as good as none.
 *
 *   GET    /api/song-imports                 those waiting, newest first
 *   POST   /api/song-imports/files?…         a file that has come: a ChordPro, or a PDF of a lead sheet or a chart. It joins the song that waits for it, or starts one
 *   GET    /api/song-imports/<id>            one of them, with its ChordPro, and its lead sheet read from the PDF
 *   PATCH  /api/song-imports/<id>            { own }: whether it is somebody's own arrangement, and so not SongSelect's
 *   DELETE /api/song-imports/<id>            saved, or not wanted
 *
 * Saving the lead sheet's PDF with its song is `PUT .../songs/<uuid>/pdf?import=<id>` (library-pdf.ts).
 */
import { hasCcliBumph } from '../../src/js/chart/ccli-licence.ts'
import { majorKeyOf } from '../../src/js/chart/pitch.ts'
import { markedFromPdf, readMarks } from '../../src/js/import/pdf-chart.ts'
import { ulid } from '../../src/js/ulid.ts'
import { toHex } from '../../src/js/utils/bytes.ts'
import type { D1Db } from './d1.ts'
import type { SongBucket } from './env.ts'
import { jsonResponse, mediaType, Refusal, readCapped } from './http.ts'
import { MAX_PDF_BYTES, readLeadSheet, readPdfChart, textOfPdf } from './read-pdf.ts'
import { insertInto, query, setting, sql } from './sql.ts'
import { annotateRequest } from './trace.ts'

/** How long a song waits after it was last changed */
export const WAITS_FOR_MS = 30 * 24 * 60 * 60 * 1000

/** A file with no row is left this long: its row is written just after it */
const ORPHAN_AFTER_MS = 24 * 60 * 60 * 1000

/** The most songs one account can have waiting: a whole library was 141 */
export const MOST_WAITING = 500

/** A ChordPro is about 3 KB */
const MAX_CHART_BYTES = 256 * 1024

/** Which of a song's two files one is */
export type Part = 'chart' | 'sheet'

/** A file of a song that waits */
interface WaitingFile {
  /** The key it says it is in: a lead sheet's is the major key of its signature, which its relative minor shares */
  key: string | null
  /** Its name, as it was chosen */
  name: string | null
  sha256: string
  /** A chart that was read from a PDF, which is not kept (absent for not): SongSelect's own ChordPro is better */
  fromPdf?: boolean
}

/** `account_song_imports.body` */
interface Body {
  title: string
  ccli: string | null
  /** SongSelect's, going by where it came from or by CCLI's wording in it */
  songSelect: boolean
  /** The person said that it is an arrangement of their own, whatever is in its chart (absent for not) */
  own?: boolean
  /** The key picked on SongSelect's page, to start from in a setlist */
  pickedKey: string | null
  /** The files the bookmarklet found SongSelect does not have for the song */
  lacks: Part[]
  chart: WaitingFile | null
  sheet: WaitingFile | null
}

interface Row {
  import_id: string
  body: string
  version: number
  created_at: string
  expires_at: string
}

/** A file that has come, and what it says of itself */
interface Arrival {
  part: Part
  bytes: ArrayBuffer
  file: WaitingFile
  title: string
  ccli: string | null
  songSelect: boolean
}

const EXTENSION: Record<Part, string> = { chart: 'cho', sheet: 'pdf' }
const COLUMNS = sql`import_id, body, version, created_at, expires_at`

const folderOf = (accountId: string, importId: string) =>
  `account/${encodeURIComponent(accountId)}/imports/${importId}/`
// (by what is in it, so that a file that replaces another is a new object, and the row says which is the song's)
const objectKey = (accountId: string, importId: string, part: Part, file: WaitingFile) =>
  `${folderOf(accountId, importId)}${file.sha256}.${EXTENSION[part]}`

const bodyOf = (row: Row) => JSON.parse(row.body) as Body

/** A song as the answers have it: what is kept, without the hashes of its files */
function shown(row: Row) {
  const { chart, sheet, own = false, songSelect, ...rest } = bodyOf(row)
  const file = (each: WaitingFile | null) => each && { key: each.key, name: each.name }
  return {
    id: row.import_id,
    version: row.version,
    createdAt: row.created_at,
    expiresAt: row.expires_at,
    ...rest,
    // (what one of their own is, to the page: a chart with CCLI's wording in it that is not SongSelect's)
    songSelect: songSelect && !own,
    chart: file(chart),
    sheet: file(sheet),
  }
}

async function waitingOf(db: D1Db, accountId: string): Promise<Row[]> {
  const { results } = await query(
    db,
    sql`SELECT ${COLUMNS} FROM account_song_imports
      WHERE account_id = ${accountId} AND expires_at > ${new Date().toISOString()} ORDER BY import_id DESC`
  ).all<Row>()
  return results
}

async function rowOf(db: D1Db, accountId: string, importId: string): Promise<Row> {
  const row = await query(
    db,
    sql`SELECT ${COLUMNS} FROM account_song_imports
      WHERE account_id = ${accountId} AND import_id = ${importId} AND expires_at > ${new Date().toISOString()}`
  ).first<Row>()
  if (!row) throw new Refusal(404, 'That song is not waiting any more')
  return row
}

// ---- a file that has come ----

/** A title as it is compared: its letters and digits, of any alphabet */
const plainTitle = (title: string) =>
  title
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '')

/**
 * Whether a file is of a song that waits: of the same CCLI number, or, where either has none, of the same title. A file it has already is
 * replaced only by SongSelect's own, coming again. Any other is of a song of its own: two people's charts of one song are two charts, and
 * neither is to be lost.
 */
function belongsTo(body: Body, { part, file, title, ccli, songSelect }: Arrival): boolean {
  const same = body.ccli && ccli ? body.ccli === ccli : plainTitle(title) === plainTitle(body.title)
  if (!same || !plainTitle(title)) return false
  const has = body[part]
  if (!has || has.sha256 === file.sha256) return true
  return Boolean(ccli && body.ccli) && songSelect && body.songSelect && !body.own
}

/** The song with a file put in it */
function withFile(body: Body | null, arrival: Arrival, said: Said): Body {
  const { part, file, title, ccli, songSelect } = arrival
  const lacks = [...new Set([...(body?.lacks ?? []), ...said.lacks])]
  return {
    // (the ChordPro says its title best: a PDF's is read off the page, or is its file's name)
    title: body && part === 'sheet' ? body.title : title,
    ccli: ccli ?? body?.ccli ?? null,
    songSelect: songSelect || (body?.songSelect ?? false),
    ...(body?.own && { own: true }),
    pickedKey: said.pickedKey ?? body?.pickedKey ?? null,
    chart: body?.chart ?? null,
    sheet: body?.sheet ?? null,
    [part]: file,
    // (one that has come is not lacking, whatever was said before)
    lacks: lacks.filter(each => each !== part && !body?.[each]),
  }
}

/** What the page says of a file, beside the file */
interface Said {
  name: string | null
  /** From the bookmarklet */
  songSelect: boolean
  title: string | null
  ccli: string | null
  pickedKey: string | null
  lacks: Part[]
}

function saidOf(query: URLSearchParams): Said {
  const text = (name: string, most: number) => {
    const value = query.get(name)?.trim() || null
    if (value && value.length > most) throw new Refusal(400, `Invalid ${name}`)
    return value
  }
  const ccli = text('ccli', 12)
  if (ccli && !/^\d+$/.test(ccli)) throw new Refusal(400, 'Invalid ccli')
  const lacks = query.getAll('lacks')
  if (!lacks.every(each => each === 'chart' || each === 'sheet'))
    throw new Refusal(400, 'Invalid lacks')
  return {
    name: text('name', 200),
    songSelect: query.get('source') === 'songselect',
    title: text('title', 200),
    ccli,
    pickedKey: text('pickedKey', 8),
    lacks: lacks as Part[],
  }
}

const hashOf = async (bytes: ArrayBuffer) =>
  toHex(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)))

const ccliOf = (text: string | undefined) => /\d{1,12}/.exec(text ?? '')?.[0] ?? null

/** What a song is called: as its file says, else as was said with it, else its file's name */
const titleOf = (title: string | null | undefined, said: Said) =>
  (title || said.title || said.name?.replace(/\.[^.]+$/, '') || 'Untitled').slice(0, 200)

async function readChart(bytes: ArrayBuffer, said: Said): Promise<Arrival> {
  let text: string
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    throw new Refusal(400, 'That is not a text file')
  }
  if (!text.trim() || text.includes('\0')) throw new Refusal(400, 'That is not a ChordPro chart')
  // (what SongSelect answers in place of a chart it has not got, which can be saved as a file)
  if (/^\s*no chordpro for this song\W*$/i.test(text))
    throw new Refusal(422, 'SongSelect has no ChordPro for this song')
  // (loaded only now, as the reader of PDFs is: most of what the Worker does needs neither)
  const { ChordProParser } = await import('../../src/js/chart/parser.ts')
  const { metadata, sections } = new ChordProParser().parse(text)
  // (a chart that came with an email was read from its PDF before it is brought here)
  const { fromPdf, songSelect } = readMarks(text)
  // (a title and no song. One whose sections have no names is taken: they are named in the steps)
  if (!sections.some(section => section.lines.length))
    throw new Refusal(422, 'That chart has no words or chords in it')
  return {
    part: 'chart',
    bytes,
    // (a chart can say anything of itself: what is kept of it is short, and a CCLI number is a number)
    file: {
      key: metadata.key?.slice(0, 12) || null,
      name: said.name,
      sha256: await hashOf(bytes),
      ...(fromPdf && { fromPdf }),
    },
    title: titleOf(metadata.title, said),
    ccli: ccliOf(metadata.ccliSongNumber || metadata.ccli) ?? said.ccli,
    songSelect: said.songSelect || songSelect || hasCcliBumph(text),
  }
}

/** A PDF that is no lead sheet, as the ChordPro that is read from it: that is what is kept, and not the PDF (the owner, 2026-12-30) */
async function readChartOfPdf(pdf: ArrayBuffer, said: Said): Promise<Arrival> {
  const chart = await readPdfChart(pdf.slice(0))
  if (!chart) throw new Refusal(422, 'That PDF has no lead sheet or chart in it that can be read')
  const { title, key } = await textOfPdf(pdf, said.name ?? '')
  const bytes = new TextEncoder().encode(markedFromPdf(chart.chordpro, chart.unsure, chart))
  return {
    part: 'chart',
    bytes: bytes.buffer as ArrayBuffer,
    file: {
      key: chart.key ?? key,
      name: said.name,
      sha256: await hashOf(bytes.buffer as ArrayBuffer),
      fromPdf: true,
    },
    title: titleOf(chart.title || title, said),
    ccli: chart.ccli ?? said.ccli,
    // (by who printed it: any chart can have a church's CCLI licence number at its foot)
    songSelect: said.songSelect || chart.songSelect,
  }
}

async function readSheet(bytes: ArrayBuffer, said: Said): Promise<Arrival> {
  if (new TextDecoder().decode(bytes.slice(0, 5)) !== '%PDF-')
    throw new Refusal(400, 'That is not a PDF')
  // (copies: the readers may take the bytes they are given)
  const lead = await readLeadSheet(bytes.slice(0))
  const first = lead?.score.measures[0]
  if (!lead || !first) return readChartOfPdf(bytes, said)
  // (its title and key are read as music is: the first words of its text are the first ones sung, and it does not write its key.
  // Of 137 of SongSelect's, both were right in all, and the CCLI number in the text was too)
  const { ccli, songSelect } = await textOfPdf(bytes, said.name ?? '')
  return {
    part: 'sheet',
    bytes,
    file: {
      key: majorKeyOf(first.fifths),
      name: said.name,
      sha256: await hashOf(bytes),
    },
    title: titleOf(lead.score.title, said),
    ccli: ccli ?? said.ccli,
    songSelect: said.songSelect || songSelect,
  }
}

async function arrivalOf(request: Request, said: Said): Promise<Arrival> {
  const type = mediaType(request)
  if (type !== 'text/plain' && type !== 'application/pdf')
    throw new Refusal(415, 'A song is a ChordPro chart or a PDF')
  const isPdf = type === 'application/pdf'
  const blob = await readCapped(request, isPdf ? MAX_PDF_BYTES : MAX_CHART_BYTES)
  if (!blob) throw new Refusal(413, 'The file is too large')
  const bytes = await blob.arrayBuffer()
  return isPdf ? readSheet(bytes, said) : readChart(bytes, said)
}

/** Write a song as it was read, or a new one: false if it was changed, or saved, meanwhile */
async function keep(db: D1Db, accountId: string, row: Row, isNew: boolean): Promise<boolean> {
  const { import_id, body, version, created_at, expires_at } = row
  const statement = isNew
    ? insertInto('account_song_imports', {
        account_id: accountId,
        import_id,
        body,
        version,
        created_at,
        expires_at,
      })
    : sql`UPDATE account_song_imports SET ${setting({ body, version, expires_at })}
        WHERE account_id = ${accountId} AND import_id = ${import_id} AND version = ${version - 1}`
  return (await query(db, statement).run()).meta.changes > 0
}

/** Take a file that has come: into the song `import` names, or else the one that waits for it, or a new one */
export async function addFile(
  request: Request,
  db: D1Db,
  bucket: SongBucket,
  accountId: string
): Promise<Response> {
  const query = new URL(request.url).searchParams
  const said = saidOf(query)
  const into = query.get('import')
  const arrival = await arrivalOf(request, said)
  const { part, file, bytes } = arrival

  // (again if the song it goes to was changed on another device, or in another tab, since it was read)
  for (let attempt = 0; attempt < 5; attempt++) {
    const waiting = await waitingOf(db, accountId)
    const found = waiting.find(row =>
      into ? row.import_id === into : belongsTo(bodyOf(row), arrival)
    )
    if (into && !found) throw new Refusal(404, 'That song is not waiting any more')
    if (!found && waiting.length >= MOST_WAITING)
      throw new Refusal(409, 'Too many songs are waiting: save or remove some first')

    const now = Date.now()
    const before = found ? bodyOf(found) : null
    if (found && before?.chart && file.fromPdf) {
      // (it was chosen for the lead sheet the song needs, and would have taken the place of its ChordPro)
      if (into && !before.sheet)
        throw new Refusal(422, 'That PDF is a chord sheet, and not the lead sheet')
      // (the song has the ChordPro itself, which this is only a reading of)
      if (!into && !before.chart.fromPdf)
        return jsonResponse({ import: shown(found), joined: true })
    }
    const row: Row = {
      import_id: found?.import_id ?? ulid(now),
      body: JSON.stringify(withFile(before, arrival, said)),
      version: (found?.version ?? 0) + 1,
      created_at: found?.created_at ?? new Date(now).toISOString(),
      expires_at: new Date(now + WAITS_FOR_MS).toISOString(),
    }
    // (the file first, so that a row never names one that is not there)
    await bucket.put(objectKey(accountId, row.import_id, part, file), bytes, {
      httpMetadata: { contentType: part === 'sheet' ? 'application/pdf' : 'text/plain' },
    })
    if (!(await keep(db, accountId, row, !found))) continue
    const replaced = before?.[part]
    if (replaced && replaced.sha256 !== file.sha256)
      await bucket.delete([objectKey(accountId, row.import_id, part, replaced)])
    annotateRequest({
      'chordless.import.part': part,
      'chordless.import.joined': Boolean(found),
      'chordless.import.replaced': Boolean(replaced),
      'chordless.import.songselect': arrival.songSelect,
      'chordless.import.waiting': waiting.length + (found ? 0 : 1),
    })
    return jsonResponse({ import: shown(row), joined: Boolean(found) })
  }
  throw new Refusal(409, 'That song is being changed somewhere else: try again')
}

// ---- those waiting ----

export async function listSongImports(db: D1Db, accountId: string): Promise<Response> {
  return jsonResponse({ imports: (await waitingOf(db, accountId)).map(shown) })
}

async function fileOf(
  bucket: SongBucket,
  accountId: string,
  row: Row,
  part: Part
): Promise<ArrayBuffer | null> {
  const file = bodyOf(row)[part]
  if (!file) return null
  const object = await bucket.get(objectKey(accountId, row.import_id, part, file))
  if (!object) throw new Error(`The ${part} of a waiting song is not in storage`)
  return object.arrayBuffer()
}

/** All there is of one song, to be looked at and saved: its ChordPro, and its lead sheet as MusicXML */
export async function readSongImport(
  db: D1Db,
  bucket: SongBucket,
  accountId: string,
  importId: string
): Promise<Response> {
  const row = await rowOf(db, accountId, importId)
  const chart = await fileOf(bucket, accountId, row, 'chart')
  const sheet = await fileOf(bucket, accountId, row, 'sheet')
  const lead = sheet && (await readLeadSheet(sheet))
  return jsonResponse({
    import: shown(row),
    chordpro: chart && new TextDecoder().decode(chart),
    /* v8 ignore next -- a sheet that could not be read was not taken: only a reader changed since would find none */
    musicxml: lead?.musicxml ?? null,
  })
}

/** The PDF of a song that waits, to be kept with the song it was saved as (library-pdf.ts) */
export async function pdfOfImport(
  db: D1Db,
  bucket: SongBucket,
  accountId: string,
  importId: string
): Promise<ArrayBuffer> {
  const pdf = await fileOf(bucket, accountId, await rowOf(db, accountId, importId), 'sheet')
  if (!pdf) throw new Refusal(404, 'That song has no lead sheet')
  return pdf
}

/** Say whether a song is somebody's own arrangement */
export async function markOwn(
  db: D1Db,
  accountId: string,
  importId: string,
  own: boolean
): Promise<Response> {
  const row = await rowOf(db, accountId, importId)
  const changed = {
    ...row,
    body: JSON.stringify({ ...bodyOf(row), own }),
    version: row.version + 1,
    expires_at: new Date(Date.now() + WAITS_FOR_MS).toISOString(),
  }
  if (!(await keep(db, accountId, changed, false)))
    throw new Refusal(409, 'That song is being changed somewhere else: try again')
  return jsonResponse({ import: shown(changed) })
}

async function deleteFiles(bucket: SongBucket, accountId: string, importId: string) {
  const { objects } = await bucket.list({ prefix: folderOf(accountId, importId) })
  if (objects.length) await bucket.delete(objects.map(object => object.key))
}

export async function removeSongImport(
  db: D1Db,
  bucket: SongBucket,
  accountId: string,
  importId: string
): Promise<Response> {
  // (the row first: files that are left behind have no row, and the daily sweep takes them)
  const { meta } = await query(
    db,
    sql`DELETE FROM account_song_imports WHERE account_id = ${accountId} AND import_id = ${importId}`
  ).run()
  if (meta.changes) await deleteFiles(bucket, accountId, importId)
  return jsonResponse({ ok: true })
}

/** The daily sweep: the songs that have waited too long, and files with no row (an account deleted, or a call cut short). How many of each */
export async function sweepSongImports(
  db: D1Db,
  bucket: SongBucket,
  now = new Date()
): Promise<{ expired: number; orphans: number }> {
  const { meta } = await query(
    db,
    sql`DELETE FROM account_song_imports WHERE expires_at <= ${now.toISOString()}`
  ).run()
  // (the files are listed before the rows are read, so that a song that comes meanwhile is not taken for one with none)
  const files: string[] = []
  let cursor: string | undefined
  do {
    const page = await bucket.list({ prefix: 'account/', cursor })
    for (const { key, uploaded } of page.objects)
      if (uploaded && now.getTime() - uploaded.getTime() > ORPHAN_AFTER_MS) files.push(key)
    cursor = page.truncated ? page.cursor : undefined
  } while (cursor)
  const { results } = await query(
    db,
    sql`SELECT account_id, import_id FROM account_song_imports`
  ).all<{ account_id: string; import_id: string }>()
  const folders = new Set(results.map(row => folderOf(row.account_id, row.import_id)))
  const orphans = files.filter(
    key => key.includes('/imports/') && !folders.has(key.slice(0, key.lastIndexOf('/') + 1))
  )
  // (R2 deletes up to a thousand at a time)
  for (let i = 0; i < orphans.length; i += 1000) await bucket.delete(orphans.slice(i, i + 1000))
  return { expired: meta.changes, orphans: orphans.length }
}
