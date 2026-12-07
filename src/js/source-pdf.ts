/**
 * Sending a song's source PDF to the server to be kept (`docs/DERIVED_CHARTS.md`, "The PDF is kept by song"). The Worker keeps every
 * upload and reads the lead sheet from it. It can only keep it for a song it has, so the song is synced first; a space that is
 * only on this device has nowhere to send it, and its PDF is not kept (as before).
 */
import type { Space } from './data-types.ts'
import { callWorker, type WorkerConnection } from './worker-call.ts'

/** The Worker's route for the PDF of a song (the uuid of any row of it), or null for a space that is not on the server */
export function sourcePdfPath(space: Space, songUuid: string): string | null {
  const song = encodeURIComponent(songUuid)
  if (space.server)
    return `/api/libraries/${encodeURIComponent(space.server.libraryId)}/songs/${song}/pdf`
  if (space.team?.churchId)
    return `/api/teams/${encodeURIComponent(space.team.id)}/library/songs/${song}/pdf`
  return null
}

/** Whether a space keeps source PDFs on the server */
export const keepsSourcePdfs = (space: Space | undefined): space is Space =>
  Boolean(space && !space.readOnly && (space.server || space.team?.churchId))

/** Send one PDF (it throws a `TeamError` with the Worker's reason if it is refused); false if the space has nowhere to keep it */
export async function uploadSourcePdf(
  space: Space,
  songUuid: string,
  pdf: ArrayBuffer,
  connection: WorkerConnection,
  name?: string
): Promise<boolean> {
  const path = sourcePdfPath(space, songUuid)
  if (!path) return false
  await callWorker(
    {
      method: 'PUT',
      path,
      query: { origin: 'import', ...(name ? { name: name.slice(0, 200) } : {}) },
      body: new Blob([pdf], { type: 'application/pdf' }),
    },
    connection
  )
  return true
}

/** A lead sheet PDF waiting to be sent, by the uuid of its song */
export type PendingPdfs = Map<string, { pdf: ArrayBuffer; name: string }>

/**
 * Send what waits, once the space's songs are synced (the server can only keep a PDF for a song it has). Each one sent is taken out
 * of `pending`, so that after a failure (which is thrown) what is left is what still has to go. A space with nowhere to keep them sends none.
 */
export async function sendSourcePdfs(
  space: Space | undefined,
  pending: PendingPdfs,
  sync: (spaceId: string) => Promise<unknown>,
  connection: WorkerConnection
): Promise<void> {
  if (!pending.size || !keepsSourcePdfs(space)) return
  await sync(space.id)
  for (const [uuid, { pdf, name }] of [...pending]) {
    await uploadSourcePdf(space, uuid, pdf, connection, name)
    pending.delete(uuid)
  }
}
