/**
 * Putting a space back to what an export holds ("Reset from import", docs/SPACES.md, "Export and
 * import"): a restore from a backup, or the way to take a library repaired off to the side.
 *
 * An import only adds, so a changed chart in a file could never replace the one here. A reset
 * does, matching by identity (a chart's uuid, a setlist's id), and changes only what differs:
 *
 * - **In both, and different:** the file's content replaces the content here. The record keeps
 *   its uuid (so the capo and sections kept on this device for the song stay with it) and its link
 *   to its song in the library, which makes the change an ordinary local edit: the next sync sends it as
 *   an update of the same song. What the file does not say (an older one says nothing of the order a song
 *   is sung in, and none says what a newer app put in a setlist, or which songs a person added to it for
 *   themselves) is left as it is here.
 * - **Only in the file:** added, with the uuid it has there, so the setlists that name it find it.
 * - **Only here:** kept, and counted. A deletion of a song in the file is a decision this does not
 *   take; the plan says how many there are.
 * - **Lead sheets:** put on the songs that have none here; a song's sheet that is here is kept, as
 *   a sheet is derived data (docs/LEAD_SHEETS.md) and a reset is about what people wrote.
 *
 * What it replaces is first counted (`planReset`), with the records that are newer here than in
 * the file, so the user is told what a reset undoes before it is done.
 */

import type { FormDocument } from '../chart/song-form-document.ts'
import type { ChartEdit, ChordProRecord, Setlist, SongRecord } from '../data-types.ts'
import type { ChordlessDB } from '../db.ts'
import { CONTENT_FIELDS } from '../library/song-fields.ts'
import { setlistContent, setlistContentHash, withLocalSongs } from '../sync/setlist-hash.ts'
import { ulid } from '../ulid.ts'
import type { SpaceExport } from './space-export.ts'
import { editOf } from './space-transfer.ts'

/** A song or setlist a reset would touch */
export interface ResetItem {
  /** A song's uuid, or a setlist's id */
  id: string
  label: string
  /** Whether the copy here was changed after the file's was: a reset undoes that */
  newerHere: boolean
}

export interface ResetPlan {
  songsReplaced: ResetItem[]
  songsAdded: ResetItem[]
  songsSame: number
  /** Here and not in the file: kept */
  songsOnlyHere: number
  setlistsReplaced: ResetItem[]
  setlistsAdded: ResetItem[]
  setlistsSame: number
  setlistsOnlyHere: number
}

/** What a reset did */
export type ResetReport = Pick<
  ResetPlan,
  'songsSame' | 'songsOnlyHere' | 'setlistsSame' | 'setlistsOnlyHere'
> & {
  songsReplaced: number
  songsAdded: number
  setlistsReplaced: number
  setlistsAdded: number
  /** Lead sheets the file had for songs that had none */
  scoresAdded: number
}

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)

/**
 * What a person decided of the order a song is sung in: the rest of its form is worked out from the chart and the lead sheet, and a form
 * worked out again since the file was made is not a change to undo
 */
function decidedIn(form: SongRecord['form']) {
  const { structures, default: chosen } = (form ?? {}) as Partial<FormDocument>
  return [structures?.edited, chosen?.by === 'person' ? chosen.structure : null]
}

/** A chart as the file has it: its text, and the text before the edit where it is an edited one */
interface FileChart {
  content: string | undefined
  edit: ChartEdit | undefined
}

const chartIn = (exported: SpaceExport, { chordproFileId }: SongRecord): FileChart => ({
  content: exported.chordpro.get(chordproFileId),
  edit: exported.edits.get(chordproFileId),
})

/** Whether a song differs from the file's: its chart, or what the record says of it. What the file does not say is no difference */
function songDiffers(
  here: SongRecord,
  there: SongRecord,
  hereChart: ChordProRecord | undefined,
  { content, edit }: FileChart
): boolean {
  if (hereChart?.content !== content || (edit && hereChart?.base !== edit.base)) return true
  if (there.form && !same(decidedIn(here.form), decidedIn(there.form))) return true
  return CONTENT_FIELDS.some(
    field => there[field] !== undefined && !same(here[field], there[field])
  )
}

/** A setlist as an export holds it: no sync state */
function exportedForm(setlist: Setlist): Setlist {
  return setlistContent(setlist) as Setlist
}

/** The file's setlist in place of the one here, with what this one has that a file does not say: `exportedForm` leaves it out */
function putBack(there: Setlist, here: Setlist): Partial<Setlist> {
  const { version, spaceDataBody, unknown } = here
  const wasHere = new Map(here.songs.map(entry => [entry.songId, entry]))
  const songs = structuredClone(there.songs).map(entry => ({
    ...entry,
    spaceDataExtra: wasHere.get(entry.songId)?.spaceDataExtra,
    unknown: wasHere.get(entry.songId)?.unknown,
  }))
  return {
    ...structuredClone(there),
    version,
    spaceDataBody,
    unknown,
    songs: withLocalSongs(songs, here.songs),
  }
}

const setlistLabel = (setlist: Setlist) =>
  [setlist.date, setlist.name || setlist.type].filter(Boolean).join(' ')

const newer = (here: string | undefined, there: string | undefined) =>
  Boolean(here && there && here > there)

/** What a reset to this export would do to the space. Changes nothing. */
export async function planReset(exported: SpaceExport, db: ChordlessDB): Promise<ResetPlan> {
  const plan: ResetPlan = {
    songsReplaced: [],
    songsAdded: [],
    songsSame: 0,
    songsOnlyHere: 0,
    setlistsReplaced: [],
    setlistsAdded: [],
    setlistsSame: 0,
    setlistsOnlyHere: 0,
  }

  const songsHere = new Map(
    (await db.getAllSongs({ includeDeleted: true })).map(song => [song.uuid, song])
  )
  for (const there of exported.songs) {
    const here = songsHere.get(there.uuid)
    const item = { id: there.uuid, label: there.title, newerHere: false }
    if (!here) plan.songsAdded.push(item)
    else if (
      songDiffers(here, there, await db.getChordPro(here.chordproFileId), chartIn(exported, there))
    ) {
      plan.songsReplaced.push({
        ...item,
        newerHere: newer(here.modifiedDate, there.modifiedDate),
      })
    } else plan.songsSame++
  }
  const songsThere = new Set(exported.songs.map(song => song.uuid))
  plan.songsOnlyHere = [...songsHere.keys()].filter(uuid => !songsThere.has(uuid)).length

  // (a received share is someone else's and kept apart, as in an export; a setlist that was
  // deleted here counts as absent, so the file brings it back)
  const setlistsHere = new Map(
    (await db.getAllSetlists())
      .filter(setlist => !setlist.received && !setlist.deletedAt)
      .map(setlist => [setlist.id, setlist])
  )
  for (const there of exported.setlists) {
    const here = setlistsHere.get(there.id)
    const item = { id: there.id, label: setlistLabel(there), newerHere: false }
    if (!here) plan.setlistsAdded.push(item)
    else if (setlistContentHash(exportedForm(here)) !== setlistContentHash(there)) {
      plan.setlistsReplaced.push({
        ...item,
        newerHere: newer(here.modifiedDate, there.modifiedDate),
      })
    } else plan.setlistsSame++
  }
  const setlistsThere = new Set(exported.setlists.map(setlist => setlist.id))
  plan.setlistsOnlyHere = [...setlistsHere.keys()].filter(id => !setlistsThere.has(id)).length
  return plan
}

/**
 * Put the space's charts and setlists back to what the export holds (see the top of this file),
 * changing only what differs. Everything it writes is stamped as changed now, so sync sends it.
 */
export async function resetToExport(exported: SpaceExport, db: ChordlessDB): Promise<ResetReport> {
  const plan = await planReset(exported, db)
  const now = new Date().toISOString()

  const replacing = new Set(plan.songsReplaced.map(item => item.id))
  const adding = new Set(plan.songsAdded.map(item => item.id))
  for (const there of exported.songs) {
    if (!replacing.has(there.uuid) && !adding.has(there.uuid)) continue
    const here = await db.getSong(there.uuid)
    const { content, edit } = chartIn(exported, there)
    if (content === undefined) continue
    // (the chart keeps the id it has here; a new song gets one of its own: the file's is a path)
    const chordproFileId = here?.chordproFileId ?? `chordpro-${ulid()}`
    const chart = here ? await db.getChordPro(chordproFileId) : undefined
    const sameText = chart?.content === content
    await db.saveChordPro({
      id: chordproFileId,
      ...(edit ?? (chart && sameText ? editOf(chart) : undefined)),
      ...(chart?.unknown ? { unknown: chart.unknown } : {}),
      content,
      contentHash: there.contentHash,
      createdDate: chart?.createdDate ?? now,
      modifiedDate: now,
    })
    // (over the song here, for what the file does not say, and for its link to the library: the
    // difference from what was last synced is what makes sync send it)
    await db.saveSong({
      ...here,
      ...there,
      // (how a chart was made is said of its text: a chart a person wrote, put back over a generated one, must not be taken for one
      // that can be made again)
      ...(here && !sameText
        ? { generator: there.generator ?? null, detection: there.detection ?? null }
        : {}),
      ...(here?.deletedAt ? { deletedAt: here.deletedAt } : {}),
      chordproFileId,
      modifiedDate: now,
      metadataChangedAt: now,
    })
  }

  // (after the songs: a sheet is of a song that is here by now)
  let scoresAdded = 0
  for (const score of exported.scores) {
    if (!(await db.getSong(score.uuid)) || (await db.getScore(score.uuid))) continue
    await db.saveScore(score)
    scoresAdded++
  }

  // (the people first: a setlist whose leader is not stored shows none)
  await db.addPeople(exported.people)
  const replacingSetlists = new Set(plan.setlistsReplaced.map(item => item.id))
  const addingSetlists = new Set(plan.setlistsAdded.map(item => item.id))
  for (const there of exported.setlists) {
    if (replacingSetlists.has(there.id)) {
      await db.updateSetlist(there.id, draft => {
        const record = draft as unknown as Record<string, unknown>
        const back = putBack(there, structuredClone(draft))
        for (const key of Object.keys(record)) delete record[key]
        Object.assign(record, back, { modifiedDate: now })
      })
    } else if (addingSetlists.has(there.id)) {
      await db.saveSetlist({ ...structuredClone(there), modifiedDate: now })
    }
  }

  return {
    songsReplaced: plan.songsReplaced.length,
    songsAdded: plan.songsAdded.length,
    songsSame: plan.songsSame,
    songsOnlyHere: plan.songsOnlyHere,
    setlistsReplaced: plan.setlistsReplaced.length,
    setlistsAdded: plan.setlistsAdded.length,
    setlistsSame: plan.setlistsSame,
    setlistsOnlyHere: plan.setlistsOnlyHere,
    scoresAdded,
  }
}
