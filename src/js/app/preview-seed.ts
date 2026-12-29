/**
 * Starting a branch preview with songs in it (docs/PREVIEWS.md): the dev server may hand the page an
 * export (vite-plugins/preview-seed.ts), and an empty Personal space imports it. Run from the app's
 * start-up in dev only (`import.meta.env.DEV`), so a build carries none of it.
 *
 * Only an empty space is seeded, so what a tester then adds, changes or deletes is left alone; clearing
 * the site's data brings the seed back.
 */
import { type ChordlessDB, openSpace } from '../db.ts'
import { ensureDefaultSpace, ensurePersonalSpace, listSpaces } from '../spaces/space.ts'
import { importIntoSpace, readExport } from '../spaces/space-export.ts'
import { fetchInTime, within } from '../utils/fetch-in-time.ts'

export const SEED_URL = '/__preview-seed.zip'

/** The songs and setlists added, or null where there was no seed to use or the space already had songs */
export async function seedFromPreview(
  fetchSeed: () => Promise<Response> = () =>
    fetchInTime(SEED_URL, { cache: 'no-store' }, within(5000)),
  findPersonalSpace: () => Promise<string> = personalSpaceId
): Promise<{ songs: number; setlists: number } | null> {
  const response = await fetchSeed().catch(() => null)
  // (a server with no seed may answer any path with its start page: only a zip counts)
  if (!response?.ok || !response.headers.get('content-type')?.includes('zip')) return null
  const exported = await readExport(await response.blob())

  const id = await findPersonalSpace()
  const db = await openSpace(id)
  try {
    return await seedIfEmpty(db, exported)
  } finally {
    db.db?.close()
  }
}

/** Import into a space that has no songs */
export async function seedIfEmpty(
  db: ChordlessDB,
  exported: Awaited<ReturnType<typeof readExport>>
): Promise<{ songs: number; setlists: number } | null> {
  if ((await db.getAllSongs()).length > 0) return null
  const report = await importIntoSpace(exported, db)
  return { songs: report.songsAdded, setlists: report.setlistsAdded }
}

/* v8 ignore start -- glue over listSpaces and ensurePersonalSpace (tests/space.test.ts); a test of it
   would change the spaces other test files, run alongside, are using */
/** The device's Personal space (the first without a team), made if it has none */
async function personalSpaceId(): Promise<string> {
  let spaces = await listSpaces()
  if (spaces.length === 0) {
    await ensureDefaultSpace()
  } else {
    await ensurePersonalSpace(spaces)
  }
  spaces = await listSpaces()
  const personal = spaces.find(space => !space.team)
  if (!personal) throw new Error('There is no Personal space to seed')
  return personal.id
}
/* v8 ignore stop */
