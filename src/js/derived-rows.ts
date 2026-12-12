/**
 * Write what a lead sheet makes of a song into the rows (`docs/DERIVED_CHARTS.md`, "The model: one row, or two"): the lead sheet goes on the
 * song's own row where the two agree, and on a row of its own where they do not ("SongSelect Lead Sheet", a variant of the first, with the
 * ChordPro made from the sheet). Made again for a new PDF, a row of the second kind is changed in place, and an edit of it is kept.
 * These write this device's database; the sync takes them to the library.
 */
import type { ChordProRecord, SongRecord } from './data-types.ts'
import type { ChordlessDB } from './db.ts'
import { type Derived, GENERATOR_VERSION } from './derived-chart.ts'
import { scoreRecord } from './score-record.ts'
import { t } from './text.ts'
import { ulid } from './ulid.ts'
import { hashText } from './utils/hash.ts'

/** What the Worker answered for a PDF: the score as MusicXML, and what was made of it */
export interface LeadSheet {
  musicxml: string
  derived: Derived
}

/** One row (the lead sheet goes on the song's own), or two (a row of its own, a variant of it) */
export type Choice = 'one-row' | 'two-rows'

/** The origin of a chart made from a lead sheet (`library_songs.import_source`) */
export const LEAD_SHEET_SOURCE = 'songselect-lead-sheet'

/** The row of a song's chart that was made from its lead sheet: its variant that has a generator */
export async function leadSheetRowOf(
  db: ChordlessDB,
  chart: SongRecord
): Promise<SongRecord | undefined> {
  return (await db.getAllSongs()).find(
    song => song.variantOf === chart.uuid && typeof song.generator === 'number'
  )
}

/**
 * Whether a row made from a lead sheet can be taken away with nothing lost: nobody has edited it, and no setlist plays it. (A row
 * that has either is left; the person decides what to do with it.)
 */
async function canMerge(db: ChordlessDB, row: SongRecord): Promise<boolean> {
  const chart = await db.getChordPro(row.chordproFileId)
  if (chart?.base !== undefined) return false
  return !(await db.getAllSetlists({ acrossLibrary: true })).some(setlist =>
    setlist.songs.some(entry => entry.songUuid === row.uuid)
  )
}

/** A ChordPro made from a lead sheet, with the song's title and the key it is written in at its head */
export function withHeader(generated: string, title: string, key: string): string {
  return `{title: ${title}}\n{key: ${key}}\n\n${generated}`
}

/** What the detector's result is, as a row keeps it (`detection` is a plain object there) */
const asDetection = (derived: Derived) => (derived.detection ? { ...derived.detection } : null)

/** The row of a song made from its lead sheet, new: the song's details, with its own uuid, chart and sync state */
function newLeadSheetRow(chart: SongRecord, sheet: LeadSheet, text: string): SongRecord {
  const now = new Date().toISOString()
  return {
    uuid: ulid(),
    id: chart.id,
    variantOf: chart.uuid,
    isDefault: false,
    variantLabel: t('variant-songselect-lead-sheet'),
    chordproFileId: `chordpro-${ulid()}`,
    ccliNumber: chart.ccliNumber,
    title: chart.title,
    titleNormalized: chart.titleNormalized,
    author: chart.author,
    copyright: chart.copyright,
    key: sheet.derived.sheetKey,
    originalKey: chart.originalKey,
    tempo: chart.tempo,
    originalTempo: chart.originalTempo,
    time: chart.time,
    licence: chart.licence ?? null,
    importDate: now,
    importUser: chart.importUser,
    importSource: LEAD_SHEET_SOURCE,
    sourceUrl: chart.sourceUrl,
    modifiedDate: now,
    contentHash: hashText(text),
    generator: GENERATOR_VERSION,
    detection: null,
  }
}

/** Whether what the detector found is the same as what a row keeps (the objects are plain JSON) */
const sameFound = (kept: unknown, found: unknown) =>
  JSON.stringify(kept ?? null) === JSON.stringify(found ?? null)

/** Make the row of a song's lead sheet again for a new PDF: its text is replaced, and an edit of it is kept, with the new text beside it */
async function remakeLeadSheetRow(
  db: ChordlessDB,
  row: SongRecord,
  sheet: LeadSheet,
  text: string
): Promise<SongRecord> {
  const chart = (await db.getChordPro(row.chordproFileId)) as ChordProRecord
  const edited = chart.base !== undefined
  // (the same sheet again: the row is as it would be made, so nothing is written, and nothing is marked as changed)
  const score = await db.getScore(row.uuid)
  if (
    !edited &&
    chart.content === text &&
    score?.xml === sheet.musicxml &&
    row.generator === GENERATOR_VERSION
  )
    return row
  const saved: ChordProRecord = {
    ...chart,
    modifiedDate: new Date().toISOString(),
    // (an edited row keeps what it shows; the text the sheet makes is now what the edit is of, and `editedFrom` no longer matches it)
    ...(edited ? { base: text } : { content: text, contentHash: hashText(text) }),
  }
  const song: SongRecord = {
    ...row,
    key: edited ? row.key : sheet.derived.sheetKey,
    generator: GENERATOR_VERSION,
    detection: null,
    modifiedDate: saved.modifiedDate as string,
    contentHash: saved.contentHash,
  }
  await db.saveLibraryBundle(
    song,
    saved,
    scoreRecord(row.uuid, sheet.musicxml, sheet.derived.sheetKey, await db.getScore(row.uuid))
  )
  return song
}

/**
 * Put a PDF's lead sheet on a song that has a chart (the SongSelect ChordPro), as `choice` says; the row that now has the lead sheet is
 * returned. **One row:** the score goes on the chart's own row, with what the detector found; a row made from an earlier sheet goes, unless
 * it has an edit or a setlist plays it. **Two rows:** the chart's row has no score
 * (it is taken off a row that had one) and keeps what the detector found, which is why they are two; a row of its own has the score and the
 * ChordPro made from it, new, or made again in place if the song has one already.
 */
export async function attachLeadSheet(
  db: ChordlessDB,
  chart: SongRecord,
  sheet: LeadSheet,
  choice: Choice
): Promise<SongRecord> {
  const detection = asDetection(sheet.derived)
  if (choice === 'one-row') {
    const had = await db.getScore(chart.uuid)
    // (the same sheet again, and what was found of it the same: nothing is written)
    if (had?.xml === sheet.musicxml && sameFound(chart.detection, detection)) {
      const made = await leadSheetRowOf(db, chart)
      if (made && (await canMerge(db, made))) await db.deleteSong(made.uuid)
      return chart
    }
    await db.saveScore(scoreRecord(chart.uuid, sheet.musicxml, chart.key, had))
    const saved = await db.updateSong(chart.uuid, song => {
      song.detection = detection
    })
    // (a row made from an earlier sheet is the same song again, now that the lead sheet is on the song's own: it goes, if nothing is lost)
    const made = await leadSheetRowOf(db, chart)
    if (made && (await canMerge(db, made))) await db.deleteSong(made.uuid)
    return saved ?? chart
  }
  if (await db.getScore(chart.uuid)) await db.deleteScore(chart.uuid)
  // (the two versions are told apart by name: the chart's is called "Original" until it is named, which says nothing next to the other)
  const unnamed = !chart.variantLabel || chart.variantLabel === 'Original'
  if (unnamed || !sameFound(chart.detection, detection))
    await db.updateSong(chart.uuid, song => {
      song.detection = detection
      if (unnamed) song.variantLabel = t('variant-songselect-chordpro')
    })
  const existing = await leadSheetRowOf(db, chart)
  const text = withHeader(sheet.derived.generated, chart.title, sheet.derived.sheetKey)
  if (existing) return remakeLeadSheetRow(db, existing, sheet, text)
  const row = newLeadSheetRow(chart, sheet, text)
  const chartRecord: ChordProRecord = {
    id: row.chordproFileId,
    content: text,
    contentHash: row.contentHash,
    createdDate: row.importDate,
    modifiedDate: row.modifiedDate,
  }
  await db.saveLibraryBundle(
    row,
    chartRecord,
    scoreRecord(row.uuid, sheet.musicxml, sheet.derived.sheetKey)
  )
  return row
}

/**
 * Keep only the ChordPro chart of a song (the person chose it where the lead sheet did not match): the lead sheet is taken off the song's
 * own row, with what the detector found, and the version made from it goes unless it has an edit or a setlist plays it.
 */
export async function keepOnlyChordPro(db: ChordlessDB, chart: SongRecord): Promise<SongRecord> {
  if (await db.getScore(chart.uuid)) await db.deleteScore(chart.uuid)
  if (chart.detection)
    await db.updateSong(chart.uuid, song => {
      song.detection = null
    })
  const made = await leadSheetRowOf(db, chart)
  if (made && (await canMerge(db, made))) await db.deleteSong(made.uuid)
  return { ...chart, detection: null }
}

/**
 * Keep only the lead sheet's version of a song (the person chose it where the lead sheet did not match): the ChordPro made from the sheet
 * takes the place of the song's own chart, on the same row, so setlists keep working, and the version made from it before goes.
 */
export async function keepOnlyLeadSheet(
  db: ChordlessDB,
  chart: SongRecord,
  sheet: LeadSheet
): Promise<SongRecord> {
  const text = withHeader(sheet.derived.generated, chart.title, sheet.derived.sheetKey)
  const record = (await db.getChordPro(chart.chordproFileId)) as ChordProRecord
  const { base: _base, editedFrom: _editedFrom, ...plain } = record
  const now = new Date().toISOString()
  const row: SongRecord = {
    ...chart,
    key: sheet.derived.sheetKey,
    generator: GENERATOR_VERSION,
    detection: null,
    modifiedDate: now,
    contentHash: hashText(text),
  }
  await db.saveLibraryBundle(
    row,
    { ...plain, content: text, contentHash: row.contentHash, modifiedDate: now },
    scoreRecord(chart.uuid, sheet.musicxml, sheet.derived.sheetKey, await db.getScore(chart.uuid))
  )
  const made = await leadSheetRowOf(db, chart)
  if (made && (await canMerge(db, made))) await db.deleteSong(made.uuid)
  return row
}
