/**
 * Editing a row's ChordPro, as a layer (`docs/DERIVED_CHARTS.md`, "Editing"): the edited text is what the row shows, in every view of it,
 * and the text before the edit is kept beside it, so that it can be given back, or copied as a version on purpose. This is the data and the
 * plumbing; the chart editor that calls it is not built (docs/CHART_EDITOR.md). An edit never changes which row is the song's default version.
 */
import type { SongRecord } from '../data-types.ts'
import type { ChordlessDB } from '../db.ts'
import { scoreRecord } from '../score/score-record.ts'
import { sha256Hex } from '../utils/bytes.ts'
import { hashText } from '../utils/hash.ts'
import { refreshDetection } from './detection-gate.ts'
import { saveTogether } from './library-draft.ts'
import { createSong } from './song-add.ts'

/** What a row's chart is now, and the song it is the chart of; undefined where either is not there */
async function chartOf(db: ChordlessDB, uuid: string) {
  const song = await db.getSong(uuid)
  const chart = song && (await db.getChordPro(song.chordproFileId))
  return song && chart ? { song, chart } : undefined
}

/** Keep a chart's new text, with the song's hash of it, and check it against the lead sheet again */
async function keep(
  db: ChordlessDB,
  uuid: string,
  chart: NonNullable<Awaited<ReturnType<typeof chartOf>>>['chart']
): Promise<void> {
  const now = new Date().toISOString()
  await db.saveChordPro({ ...chart, contentHash: hashText(chart.content), modifiedDate: now })
  await db.updateSong(uuid, row => {
    row.contentHash = hashText(chart.content)
    row.modifiedDate = now
  })
  await refreshDetection(db, uuid)
}

/**
 * The row shows this text from now on. The text before the first edit is kept (`base`), with its hash (`editedFrom`); an edit back to that
 * text is no edit, and the row is as it was before any.
 */
export async function editChart(db: ChordlessDB, uuid: string, text: string): Promise<void> {
  const found = await chartOf(db, uuid)
  if (!found || found.chart.content === text) return
  const { chart } = found
  const base = chart.base ?? chart.content
  const { base: _was, editedFrom: _from, ...plain } = chart
  await keep(
    db,
    uuid,
    text === base
      ? { ...plain, content: text }
      : {
          ...plain,
          content: text,
          base,
          editedFrom: chart.base === undefined ? await sha256Hex(chart.content) : chart.editedFrom,
        }
  )
}

/** Give back the text before the edits: the row shows it again, and has no edit */
export async function resetEdit(db: ChordlessDB, uuid: string): Promise<void> {
  const found = await chartOf(db, uuid)
  if (found?.chart.base === undefined) return
  const { base, editedFrom: _from, ...plain } = found.chart
  await keep(db, uuid, { ...plain, content: base })
}

/**
 * Whether the row's edits were made on an older text than the one it now has beside them: a new PDF or a better generator made the row again
 * while it was edited (`derived-rows.ts`), and the person has not said whether to keep the edits
 */
export async function editsAreBehind(db: ChordlessDB, uuid: string): Promise<boolean> {
  const chart = (await chartOf(db, uuid))?.chart
  return chart?.base !== undefined && (await sha256Hex(chart.base)) !== chart.editedFrom
}

/** Keep the edits on the new text: they are now the edits of it, and the row is no longer behind */
export async function keepEdits(db: ChordlessDB, uuid: string): Promise<void> {
  const chart = (await chartOf(db, uuid))?.chart
  if (chart?.base === undefined) return
  await db.saveChordPro({ ...chart, editedFrom: await sha256Hex(chart.base) })
}

/**
 * A proper version: a copy of what the row shows now, made on purpose and named, a version of the row (copy on write, docs/SONG_VERSIONS.md).
 * It is the song as this device has it: the order it is sung in, the key and tempo it was given and its lead sheet go with the text. The
 * row keeps its edit, so it can still be reset.
 */
export async function copyAsVersion(
  db: ChordlessDB,
  uuid: string,
  label: string
): Promise<SongRecord> {
  return saveTogether(db, async draft => {
    const found = await chartOf(draft, uuid)
    if (!found) throw new Error(`Song not found: ${uuid}`)
    const { song, chart } = found
    const added = await createSong(
      chart.content,
      {
        versionOf: uuid,
        versionLabel: label,
        id: song.id,
        ccliNumber: song.ccliNumber,
        title: song.title,
        forceNew: true,
        evenIfDeleted: true,
      },
      draft
    )
    const score = await draft.getScore(uuid)
    if (score) await draft.saveScore(scoreRecord(added.uuid, score.xml, score.key))
    const { key, tempo, form, licence } = song
    return draft.saveSong({ ...added, key, tempo, form, licence })
  })
}
