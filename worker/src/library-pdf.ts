/**
 * The source PDF of a library song (docs/CENTRAL_STORAGE.md, step 4), kept as it came in private R2.
 * It belongs to the song, not to one chart of it: the key is the song's `song_id`, which every variant of
 * the song shares, so two rows of one song (a ChordPro and its lead sheet version,
 * docs/DERIVED_CHARTS.md) reach the same PDF. The route still names one chart's uuid, and finds the song from it.
 * Every import is kept, under a key that sorts newest first, and the newest is the song's PDF: nothing
 * is overwritten, so a mistaken import can be undone, and two at once are two objects, not a clash.
 * Who imported it, how and when are the object's own metadata: there is no table. The Worker reads
 * the lead sheet from it and answers with the MusicXML, for the song's bundle.
 * Private like the song bundles: every call rechecks the account's membership of the library.
 */
import type { Derived } from '../../src/js/derived-chart.ts'
import type { Score } from '../../src/js/score.ts'
import type { Env, SongBucket } from './env.ts'
import { jsonResponse, Refusal, refusing } from './http.ts'
import { authorizeLibrary, canWrite } from './library-songs.ts'

const PATH =
  /^\/api\/(libraries|teams)\/([A-Za-z0-9_-]{1,64})\/(?:library\/)?songs\/([A-Za-z0-9_-]{1,64})\/pdf$/

/** A lead sheet is about 125 KB, and the largest of 137 was 211 KB */
const MAX_PDF_BYTES = 1024 * 1024

/**
 * A key that sorts before every earlier one (R2 lists in key order): the time counted down, then a
 * random part so that two imports in the same millisecond are two objects
 */
const newKey = (prefix: string) =>
  `${prefix}${String(9_999_999_999_999 - Date.now()).padStart(13, '0')}-${crypto.randomUUID().slice(0, 8)}.pdf`

export const isLibraryPdfPath = (path: string) => PATH.test(path)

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
    return null
  }
  /* v8 ignore stop */
}

export function handleLibraryPdf(request: Request, env: Env): Promise<Response> {
  const answer = refusing(async () => {
    const url = new URL(request.url)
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
      if (!/^application\/pdf\b/i.test(request.headers.get('Content-Type') ?? ''))
        throw new Refusal(415, 'A source must be a PDF')
      if (Number(request.headers.get('Content-Length')) > MAX_PDF_BYTES)
        throw new Refusal(413, 'The PDF is too large')
      const pdf = await request.arrayBuffer()
      if (pdf.byteLength > MAX_PDF_BYTES) throw new Refusal(413, 'The PDF is too large')
      if (new TextDecoder().decode(pdf.slice(0, 5)) !== '%PDF-')
        throw new Refusal(400, 'That is not a PDF')
      const origin = url.searchParams.get('origin') ?? 'file'
      if (!/^[a-z][a-z0-9-]{0,31}$/.test(origin)) throw new Refusal(400, 'Invalid origin')
      const name = url.searchParams.get('name')
      if (name !== null && (name.length < 1 || name.length > 200))
        throw new Refusal(400, 'Invalid file name')

      await bucket.put(newKey(prefix), pdf, {
        httpMetadata: { contentType: 'application/pdf' },
        customMetadata: {
          origin,
          ...(name === null ? {} : { name }),
          importedBy: accountId,
          importedAt: new Date().toISOString(),
        },
      })
      // (a copy: the reader may take the bytes it is given)
      const lead = await readLeadSheet(pdf.slice(0))
      return jsonResponse({
        sizeBytes: pdf.byteLength,
        musicxml: lead?.musicxml ?? null,
        derived: lead ? await derive(lead, await chordproOf(bucket, song.bundle_ref)) : null,
      })
    }
    throw new Refusal(404, 'Not found')
  })
  return answer.then(response => {
    const headers = new Headers(response.headers)
    headers.set('Cache-Control', 'private, no-store')
    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers,
    })
  })
}
