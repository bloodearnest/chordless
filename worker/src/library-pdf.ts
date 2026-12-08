/**
 * The source PDF of a library song (docs/CENTRAL_STORAGE.md, step 4), kept as it came in private R2.
 * It belongs to the song, not to one chart of it: the key is the song's `song_id`, which every variant of
 * the song shares, so two rows of one song (a ChordPro and its lead sheet version,
 * docs/DERIVED_CHARTS.md) reach the same PDF. The route still names one chart's uuid, and finds the song from it.
 * Every import that says something new is kept, under a key that sorts newest first, and the newest is the song's PDF: nothing
 * is overwritten, so a mistaken import can be undone, and two at once are two objects, not a clash. An import of the same PDF, or of
 * another that reads as the same lead sheet (the same MusicXML), is kept nowhere: it is no change (`unchanged` in the answer).
 * Who imported it, how and when are the object's own metadata: there is no table. The Worker reads
 * the lead sheet from it and answers with the MusicXML, for the song's bundle.
 * Private like the song bundles: every call rechecks the account's membership of the library.
 */

import type { Derived } from '../../src/js/derived-chart.ts'
import type { Score } from '../../src/js/score.ts'
import { sha256Hex, toHex } from '../../src/js/utils/bytes.ts'
import type { Env, SongBucket } from './env.ts'
import { jsonResponse, privateResponse, Refusal, refusing } from './http.ts'
import { authorizeLibrary, canWrite } from './library-songs.ts'
import { recordError } from './trace.ts'

const PATH =
  /^\/api\/(libraries|teams)\/([A-Za-z0-9_-]{1,64})\/(?:library\/)?songs\/([A-Za-z0-9_-]{1,64})\/pdf$/
/** Where an import stages a PDF, before the song it belongs to is known (docs/DERIVED_CHARTS.md, "The staged import") */
const STAGE_PATH = /^\/api\/(libraries|teams)\/([A-Za-z0-9_-]{1,64})\/(?:library\/)?import\/pdfs$/
/** A staged PDF nobody imported is taken away after this long */
const STAGED_FOR_MS = 3 * 24 * 60 * 60 * 1000

/** A lead sheet is about 125 KB, and the largest of 137 was 211 KB */
const MAX_PDF_BYTES = 1024 * 1024

/**
 * A key that sorts before every earlier one (R2 lists in key order): the time counted down, then a
 * random part so that two imports in the same millisecond are two objects
 */
const newKey = (prefix: string) =>
  `${prefix}${String(9_999_999_999_999 - Date.now()).padStart(13, '0')}-${crypto.randomUUID().slice(0, 8)}.pdf`

export const isLibraryPdfPath = (path: string) => PATH.test(path) || STAGE_PATH.test(path)

/** The lead sheet in a PDF, as the score and as MusicXML, or null when it is not one that can be read */
async function readLeadSheet(pdf: ArrayBuffer): Promise<{ score: Score; musicxml: string } | null> {
  // (loaded only now: it is large, and most of what the Worker does never reads a PDF)
  const [{ readScorePdf }, { writeMusicXml }] = await Promise.all([
    import('../../src/js/score-pdfjs.ts'),
    import('../../src/js/score-musicxml.ts'),
  ])
  const score = await readScorePdf(pdf)
  return score ? { score, musicxml: writeMusicXml(score) } : null
}

/** The ChordPro of the song's chart, as its bundle keeps it: null where it has none, or cannot be read */
async function chordproOf(bucket: SongBucket, ref: string | null): Promise<string | null> {
  if (!ref) return null
  try {
    const object = await bucket.get(ref)
    const bundle = object ? JSON.parse(await object.text()) : null
    return typeof bundle?.chordpro === 'string' ? bundle.chordpro : null
  } catch {
    return null
  }
}

/**
 * What the lead sheet makes of the song, with the song's own ChordPro (docs/DERIVED_CHARTS.md, "Who makes what"): the ChordPro made from
 * it, what the detector found between the two, and whether that makes the song one row or two. Nothing is written: the client
 * chooses, and writes the rows. It is an addition to the answer: whatever goes wrong here, the PDF is kept and the answer has the
 * score, as it always had.
 */
async function derive(
  lead: { score: Score; musicxml: string },
  chordpro: string | null
): Promise<Derived | null> {
  try {
    const { deriveFromLeadSheet } = await import('../../src/js/derived-chart.ts')
    return await deriveFromLeadSheet(lead.score, lead.musicxml, chordpro)
    /* v8 ignore start -- the generator is pure and tested over every lead sheet there is; this is only so that it can never stop a PDF being kept */
  } catch (error) {
    console.error('[LibraryPdf] Could not derive a chart from the lead sheet:', error)
    recordError(error)
    return null
  }
  /* v8 ignore stop */
}

/** The PDF's own text, as the import pairs it with a ChordPro: the title, the key and the CCLI number printed on it */
async function textOf(pdf: ArrayBuffer, name: string) {
  const [{ readPdfText }, { parseChartText }] = await Promise.all([
    import('../../src/js/pdf-text.ts'),
    import('../../src/js/email-setlist.ts'),
  ])
  const { title, textTitle, key, ccli } = parseChartText(await readPdfText(pdf.slice(0)), name)
  return { title, textTitle: textTitle ?? null, key, ccli }
}

/** Take away the staged PDFs that nobody imported (the oldest are listed first; a few at a time is enough, as each import comes here) */
async function sweepStaged(bucket: SongBucket, prefix: string): Promise<void> {
  const { objects } = await bucket.list({ prefix, limit: 20 })
  const old = objects.filter(
    object => object.uploaded && Date.now() - object.uploaded.getTime() > STAGED_FOR_MS
  )
  if (old.length) await bucket.delete(old.map(object => object.key))
}

/**
 * Stage a PDF for an import: it is kept under the library's staging prefix, read here (its lead sheet as MusicXML, and its own text),
 * and the answer is what the import needs to pair it with its ChordPro and to build the song. Nothing is a song yet: it becomes the
 * song's PDF when the import puts it there (`PUT .../songs/<uuid>/pdf?stage=<id>`). Only the account that staged it may use it.
 */
async function stage(
  request: Request,
  env: Env,
  scope: string,
  scopeId: string
): Promise<Response> {
  if (request.method !== 'POST') throw new Refusal(404, 'Not found')
  const { bucket, accountId, libraryId, permitted } = await authorizeLibrary(
    request,
    env,
    scope,
    scopeId
  )
  if (!canWrite(permitted))
    throw new Refusal(403, 'Only a worship leader or admin can change this library')
  const pdf = await readPdfBody(request)
  const name = new URL(request.url).searchParams.get('name') ?? ''
  if (name.length > 200) throw new Refusal(400, 'Invalid file name')
  const prefix = `library/${libraryId}/staging/`
  const id = crypto.randomUUID()
  await bucket.put(`${prefix}${id}.pdf`, pdf, {
    httpMetadata: { contentType: 'application/pdf' },
    customMetadata: { importedBy: accountId, importedAt: new Date().toISOString() },
  })
  await sweepStaged(bucket, prefix)
  const lead = await readLeadSheet(pdf.slice(0))
  return jsonResponse({
    stageId: id,
    sizeBytes: pdf.byteLength,
    musicxml: lead?.musicxml ?? null,
    text: await textOf(pdf, name),
  })
}

/** The body of a PDF upload, if it is one the Worker will take */
async function readPdfBody(request: Request): Promise<ArrayBuffer> {
  if (!/^application\/pdf\b/i.test(request.headers.get('Content-Type') ?? ''))
    throw new Refusal(415, 'A source must be a PDF')
  if (Number(request.headers.get('Content-Length')) > MAX_PDF_BYTES)
    throw new Refusal(413, 'The PDF is too large')
  const pdf = await request.arrayBuffer()
  if (pdf.byteLength > MAX_PDF_BYTES) throw new Refusal(413, 'The PDF is too large')
  if (new TextDecoder().decode(pdf.slice(0, 5)) !== '%PDF-')
    throw new Refusal(400, 'That is not a PDF')
  return pdf
}

export function handleLibraryPdf(request: Request, env: Env): Promise<Response> {
  const answer = refusing(async () => {
    const url = new URL(request.url)
    const staging = STAGE_PATH.exec(url.pathname)
    if (staging) return stage(request, env, staging[1], staging[2])
    const match = PATH.exec(url.pathname)
    if (!match) throw new Refusal(404, 'Not found')
    const [, scope, scopeId, songId] = match
    const { db, bucket, accountId, libraryId, permitted } = await authorizeLibrary(
      request,
      env,
      scope,
      scopeId
    )
    const song = await db
      .prepare(
        'SELECT song_id, bundle_ref FROM library_songs WHERE library_id = ? AND song_uuid = ?'
      )
      .bind(libraryId, songId)
      .first<{ song_id: string; bundle_ref: string | null }>()
    if (!song) throw new Refusal(404, 'No such song')
    // (encoded: a song's id is built from its title, and a slash in it must not be a step in the key)
    const prefix = `library/${libraryId}/song-pdfs/${encodeURIComponent(song.song_id)}/`

    if (request.method === 'GET') {
      const [newest] = (await bucket.list({ prefix, limit: 1 })).objects
      const object = newest && (await bucket.get(newest.key))
      if (!object) throw new Refusal(404, 'This song has no source PDF')
      return new Response(await object.arrayBuffer(), {
        headers: {
          'Content-Type': 'application/pdf',
          'Content-Disposition': 'attachment; filename="source.pdf"',
        },
      })
    }

    if (request.method === 'PUT') {
      if (!canWrite(permitted))
        throw new Refusal(403, 'Only a worship leader or admin can change this library')
      // (a staged PDF is taken from the staging area: nothing is sent again)
      const staged = url.searchParams.get('stage')
      let pdf: ArrayBuffer
      let stagedKey: string | null = null
      if (staged !== null) {
        if (!/^[A-Za-z0-9-]{8,64}$/.test(staged)) throw new Refusal(400, 'Invalid stage')
        stagedKey = `library/${libraryId}/staging/${staged}.pdf`
        const object = await bucket.get(stagedKey)
        // (another account's staged PDF is as good as none)
        if (!object || object.customMetadata?.importedBy !== accountId)
          throw new Refusal(404, 'No such staged PDF')
        pdf = await object.arrayBuffer()
      } else pdf = await readPdfBody(request)
      const origin = url.searchParams.get('origin') ?? 'file'
      if (!/^[a-z][a-z0-9-]{0,31}$/.test(origin)) throw new Refusal(400, 'Invalid origin')
      const name = url.searchParams.get('name')
      if (name !== null && (name.length < 1 || name.length > 200))
        throw new Refusal(400, 'Invalid file name')

      // (a copy: the reader may take the bytes it is given)
      const lead = await readLeadSheet(pdf.slice(0))
      const pdfSha = toHex(new Uint8Array(await crypto.subtle.digest('SHA-256', pdf)))
      const musicxmlSha = lead ? await sha256Hex(lead.musicxml) : null
      // An import of what the song already has is no import: the same PDF, or another PDF that says the same lead sheet (a sheet
      // printed again), keeps nothing new. What is kept is each PDF that says something new, and the newest is the song's.
      const [newest] = (await bucket.list({ prefix, limit: 1 })).objects
      const known = newest && (await bucket.get(newest.key))?.customMetadata
      const unchanged =
        Boolean(known) &&
        (known?.pdfSha === pdfSha || (musicxmlSha !== null && known?.musicxmlSha === musicxmlSha))
      if (!unchanged) {
        await bucket.put(newKey(prefix), pdf, {
          httpMetadata: { contentType: 'application/pdf' },
          customMetadata: {
            origin,
            ...(name === null ? {} : { name }),
            importedBy: accountId,
            importedAt: new Date().toISOString(),
            pdfSha,
            ...(musicxmlSha === null ? {} : { musicxmlSha }),
          },
        })
      }
      if (stagedKey) await bucket.delete([stagedKey])
      return jsonResponse({
        sizeBytes: pdf.byteLength,
        unchanged,
        musicxml: lead?.musicxml ?? null,
        derived: lead ? await derive(lead, await chordproOf(bucket, song.bundle_ref)) : null,
      })
    }
    throw new Refusal(404, 'Not found')
  })
  return answer.then(response => privateResponse(response, 'private, no-store'))
}
