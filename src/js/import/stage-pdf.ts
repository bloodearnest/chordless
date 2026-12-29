/**
 * Staging a PDF for an import (`docs/DERIVED_CHARTS.md`, "The import is staged, and it is online only"). The Worker keeps the PDF, reads
 * it (the lead sheet as MusicXML, and its own text) and answers; the browser does not read PDFs. When the import has made the song, the
 * staged PDF is moved to it (`adoptStagedPdf`), with nothing sent again.
 */

import { callWorker, type WorkerConnection } from '../account/worker-call.ts'
import type { Space } from '../data-types.ts'
import type { Score } from '../score/score.ts'
import { readMusicXml } from '../score/score-musicxml-read.ts'
import type { ChartInfo } from './email-setlist.ts'

/** The space has nowhere to stage a PDF: it is not on the server (or is read only) */
export class NoStagingError extends Error {
  constructor() {
    super('This space does not keep lead sheets')
    this.name = 'NoStagingError'
  }
}

/** What the Worker read from a staged PDF, and the id to import it by */
export interface StagedPdf {
  stageId: string
  /** The lead sheet's score, where the PDF has one that could be read */
  score: Score | null
  /** The title, key and CCLI number the PDF says of itself, as an emailed chart's are read (`email-setlist.ts`) */
  chart: ChartInfo
}

interface StageAnswer {
  stageId: string
  musicxml: string | null
  text: { title: string; textTitle: string | null; key: string | null; ccli: string | null }
}

/** The library's route on the Worker for a space: a Personal space on the server, or a church's; null where the space is not on the server */
export function importRoot(space: Space | undefined): string | null {
  if (!space || space.readOnly) return null
  if (space.server) return `/api/libraries/${encodeURIComponent(space.server.libraryId)}`
  if (space.team?.churchId) return `/api/teams/${encodeURIComponent(space.team.id)}/library`
  return null
}

/** Stage a PDF; it throws a `TeamError` with the Worker's reason if it is refused, and an error where the space has nowhere to stage it */
export async function stagePdf(
  space: Space | undefined,
  pdf: ArrayBuffer,
  name: string,
  connection: WorkerConnection
): Promise<StagedPdf> {
  const root = importRoot(space)
  if (!root) throw new NoStagingError()
  const response = await callWorker(
    {
      method: 'POST',
      path: `${root}/import/pdfs`,
      query: name ? { name: name.slice(0, 200) } : undefined,
      body: new Blob([pdf], { type: 'application/pdf' }),
    },
    connection
  )
  const answer = (await response.json()) as StageAnswer
  return {
    stageId: answer.stageId,
    score: answer.musicxml ? readMusicXml(answer.musicxml) : null,
    chart: {
      filename: name,
      title: answer.text.title,
      ...(answer.text.textTitle ? { textTitle: answer.text.textTitle } : {}),
      key: answer.text.key,
      tempo: null,
      time: null,
      ccli: answer.text.ccli,
    },
  }
}

/** The PDFs waiting for their songs, by the uuid of the song each is the PDF of: one that is staged, or that of a song waiting to be imported */
export type StagedPdfs = Map<string, string | { import: string }>

/**
 * Make what the import wrote on this device reach the server: the space's songs are synced, and then each staged PDF is made its song's
 * PDF (the Worker can only keep a PDF for a song it has); each one moved is taken out of `waiting`. It throws if either step fails, with
 * the songs still on this device and the PDFs still waiting, so that it can be asked again. A space that is not on the server has
 * nowhere to send them, and nothing is done for it.
 */
export async function keepOnServer(
  space: Space | undefined,
  waiting: StagedPdfs,
  sync: (spaceId: string) => Promise<unknown>,
  connection: WorkerConnection
): Promise<void> {
  const root = importRoot(space)
  if (!space || !root) return
  await sync(space.id)
  for (const [uuid, stageId] of [...waiting]) {
    await callWorker(
      {
        method: 'PUT',
        path: `${root}/songs/${encodeURIComponent(uuid)}/pdf`,
        query: {
          ...(typeof stageId === 'string' ? { stage: stageId } : stageId),
          origin: 'import',
        },
      },
      connection
    )
    waiting.delete(uuid)
  }
}
