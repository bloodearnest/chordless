/**
 * Write what a lead sheet makes of a song into the rows (docs/SONG_VERSIONS.md, docs/DERIVED_CHARTS.md): an import makes two versions,
 * SongSelect's ChordPro and the one made from its lead sheet, each a row of its own with one source. Made again for a new PDF, the lead
 * sheet's version is changed in place, and an edit of it is kept. These write the local IndexedDB database; the sync takes them to the
 * library.
 */
import { rangeOfChart, withRange } from './chart-range.ts'
import type { ChordProRecord, SongRecord } from './data-types.ts'
import type { ChordlessDB } from './db.ts'
import { type Derived, GENERATOR_VERSION } from './derived-chart.ts'
import { keyOfChart } from './library-repair.ts'
import { scoreRecord } from './score-record.ts'
import { LEAD_SHEET_SOURCE, SONGSELECT } from './song-source.ts'
import { keepShown, setDefaultVariant } from './song-utils.ts'
import { detailsOf, withDetails } from './song-versions.ts'
import { t } from './text.ts'
import { ulid } from './ulid.ts'
import { hashText } from './utils/hash.ts'
import type { NoteRange } from './voice-range.ts'

/** What the Worker answered for a PDF: the score as MusicXML, what was made of it, and its melody's range in the key it is written in */
export interface LeadSheet {
  musicxml: string
  derived: Derived
  range: NoteRange | null
}

/** What a version is called that nobody has named */
const UNNAMED = 'Original'

/** A ChordPro made from a lead sheet, with the song's title and the key it is written in at its head */
function withHeader(generated: string, title: string, key: string): string {
  return `{title: ${title}}\n{key: ${key}}\n\n${generated}`
}

/** What the detector's result is, as a row keeps it (`detection` is a plain object there) */
const asDetection = (derived: Derived) => (derived.detection ? { ...derived.detection } : null)

/** Whether what the detector found is the same as what a row keeps (the objects are plain JSON) */
const sameFound = (kept: unknown, found: unknown) =>
  JSON.stringify(kept ?? null) === JSON.stringify(found ?? null)

/** Whether a version is the one made from a song's lead sheet */
export const isLeadSheetVersion = (song: Pick<SongRecord, 'importSource'>): boolean =>
  song.importSource === LEAD_SHEET_SOURCE

/** The two versions an import makes of a song: SongSelect's ChordPro, and the one made from its lead sheet */
export interface Pair {
  chart?: SongRecord
  sheet?: SongRecord
}

/**
 * The chart a lead sheet's version was compared with: a SongSelect chart that is a variant of it (one the detector has looked at first,
 * and then the oldest), or else the one it is a variant of
 */
export function chartOf(sheet: SongRecord, versions: SongRecord[]): SongRecord | undefined {
  const charts = versions.filter(version => !isLeadSheetVersion(version))
  const [first] = charts
    .filter(
      version =>
        version.variantOf === sheet.uuid &&
        (version.detection || version.importSource === SONGSELECT)
    )
    .sort(
      (a, b) =>
        Number(Boolean(b.detection)) - Number(Boolean(a.detection)) || a.uuid.localeCompare(b.uuid)
    )
  return first ?? charts.find(version => version.uuid === sheet.variantOf)
}

/** A version of a song with the other one of its pair, whichever of the two it is */
export async function pairOf(db: ChordlessDB, song: SongRecord): Promise<Pair> {
  const versions = await db.getSongVariants(song.id)
  if (isLeadSheetVersion(song)) return { sheet: song, chart: chartOf(song, versions) }
  const sheet = versions.find(
    version => isLeadSheetVersion(version) && chartOf(version, versions)?.uuid === song.uuid
  )
  return { chart: song, sheet }
}

/**
 * The ChordPro of a lead sheet's version: what the sheet makes, with the details its chart gives (who wrote it, copyright, tempo, time)
 * and the melody's range. `current` is the text the version has now, for the range a person may have set
 */
export function sheetText(
  title: string,
  sheet: LeadSheet,
  chartText: string,
  current?: { text: string; sameScore: boolean }
): string {
  const { generated, sheetKey } = sheet.derived
  const charts = keyOfChart(chartText) === sheetKey ? rangeOfChart(chartText) : null
  const kept = current ? rangeOfChart(current.text) : null
  const range = (current?.sameScore ? kept : null) ?? charts ?? sheet.range ?? kept
  const headed = withHeader(generated, title, sheetKey)
  return withDetails(range ? withRange(headed, range, sheetKey) : headed, detailsOf(chartText))
}

const fileId = () => `chordpro-${ulid()}`

/** What a version of a song has of the song itself, whatever its text is */
const sharedOf = (song: SongRecord) => ({
  id: song.id,
  ccliNumber: song.ccliNumber,
  title: song.title,
  titleNormalized: song.titleNormalized,
  author: song.author,
  copyright: song.copyright,
  tempo: song.tempo,
  originalTempo: song.originalTempo,
  time: song.time,
  licence: song.licence ?? null,
  importUser: song.importUser,
  sourceUrl: song.sourceUrl,
})

/** Save a version with a text of its own, and the lead sheet it was made from (none for a chart) */
async function saveVersion(
  db: ChordlessDB,
  row: SongRecord,
  text: string,
  sheet: LeadSheet | null
): Promise<SongRecord> {
  await db.saveLibraryBundle(
    row,
    {
      id: row.chordproFileId,
      content: text,
      contentHash: row.contentHash,
      createdDate: row.importDate,
      modifiedDate: row.modifiedDate,
    },
    sheet &&
      scoreRecord(row.uuid, sheet.musicxml, sheet.derived.sheetKey, await db.getScore(row.uuid))
  )
  return row
}

/**
 * A version of its own for the lead sheet, a variant of the chart. It takes the chart's place as the song's default if `asDefault`; the
 * chart keeps its uuid, so setlists that play it go on playing it
 */
async function addSheetRow(
  db: ChordlessDB,
  chart: SongRecord,
  sheet: LeadSheet,
  chartText: string,
  asDefault: boolean
): Promise<SongRecord> {
  const now = new Date().toISOString()
  const text = sheetText(chart.title, sheet, chartText)
  const row = await saveVersion(
    db,
    {
      ...sharedOf(chart),
      uuid: ulid(),
      variantOf: chart.uuid,
      isDefault: false,
      variantLabel: t('variant-songselect-lead-sheet'),
      chordproFileId: fileId(),
      key: sheet.derived.sheetKey,
      originalKey: sheet.derived.sheetKey,
      importDate: now,
      importSource: LEAD_SHEET_SOURCE,
      modifiedDate: now,
      contentHash: hashText(text),
      generator: GENERATOR_VERSION,
      detection: null,
    },
    text,
    sheet
  )
  if (!asDefault) return row
  await setDefaultVariant(row.uuid, db)
  return (await db.getSong(row.uuid)) as SongRecord
}

/**
 * The song's own row becomes the lead sheet's version, so that setlists that play the song play it, and the chart it had goes to a new row,
 * a variant of it. The chart is written first: nothing is lost if the second write fails, and the new row is then taken away again
 */
async function takeRowForSheet(
  db: ChordlessDB,
  song: SongRecord,
  sheet: LeadSheet,
  chartText: string
): Promise<{ sheet: SongRecord; chart: SongRecord }> {
  const now = new Date().toISOString()
  const chart = await saveVersion(
    db,
    {
      ...sharedOf(song),
      uuid: ulid(),
      variantOf: song.uuid,
      isDefault: false,
      variantLabel: UNNAMED,
      chordproFileId: fileId(),
      key: song.originalKey,
      originalKey: song.originalKey,
      importDate: song.importDate,
      importSource: song.importSource,
      modifiedDate: now,
      contentHash: hashText(chartText),
      detection: asDetection(sheet.derived),
    },
    chartText,
    null
  )
  const text = sheetText(song.title, sheet, chartText)
  try {
    const row = await saveVersion(
      db,
      {
        ...song,
        variantLabel:
          song.variantLabel === UNNAMED ? t('variant-songselect-lead-sheet') : song.variantLabel,
        chordproFileId: fileId(),
        importSource: LEAD_SHEET_SOURCE,
        generator: GENERATOR_VERSION,
        detection: null,
        // (the form was worked out from the chart this row had)
        form: null,
        modifiedDate: now,
        metadataChangedAt: now,
        contentHash: hashText(text),
      },
      text,
      sheet
    )
    return { sheet: row, chart }
  } catch (error) {
    await db.deleteSong(chart.uuid)
    throw error
  }
}

/** Make a lead sheet's version again for a new PDF: its text is replaced, and an edit of it is kept, with the new text beside it */
async function remakeSheetRow(
  db: ChordlessDB,
  row: SongRecord,
  sheet: LeadSheet,
  chartText: string
): Promise<SongRecord> {
  const current = (await db.getChordPro(row.chordproFileId)) as ChordProRecord
  const score = await db.getScore(row.uuid)
  const sameScore = score?.xml === sheet.musicxml
  const edited = current.base !== undefined
  const made = current.base ?? current.content
  const text = sheetText(row.title, sheet, chartText, { text: made, sameScore })
  // (the same sheet again: the row is as it would be made, so nothing is written, and nothing is marked as changed)
  if (made === text && sameScore && row.generator === GENERATOR_VERSION) return row
  const now = new Date().toISOString()
  const { sheetKey } = sheet.derived
  // (an edited row keeps what it shows; the text the sheet makes is now what the edit is of, and `editedFrom` no longer matches it.
  // Another text is another chart record: what was parsed is remembered by the record's id)
  const chart: ChordProRecord = edited
    ? { ...current, base: text, modifiedDate: now }
    : { ...current, id: fileId(), content: text, contentHash: hashText(text), modifiedDate: now }
  const song: SongRecord = {
    ...row,
    chordproFileId: chart.id,
    // (a key the person chose stays, unless the sheet is now in another)
    ...(edited || row.originalKey === sheetKey ? {} : { key: sheetKey, originalKey: sheetKey }),
    generator: GENERATOR_VERSION,
    detection: null,
    modifiedDate: now,
    contentHash: chart.contentHash,
  }
  await db.saveLibraryBundle(song, chart, scoreRecord(row.uuid, sheet.musicxml, sheetKey, score))
  // (no setlist changes key with it)
  await keepShown(db, row, song)
  return song
}

/** Keep what the detector found on the chart's row, where it is not what the row says already */
async function keepFound(db: ChordlessDB, chart: SongRecord, sheet: LeadSheet): Promise<void> {
  const detection = asDetection(sheet.derived)
  if (sameFound(chart.detection, detection)) return
  await db.updateSong(chart.uuid, song => {
    song.detection = detection
  })
}

/** The rows a lead sheet was put on: the version that has it, and those that are new */
export interface AttachedSheet {
  sheet: SongRecord
  made: SongRecord[]
}

/**
 * Put a PDF's lead sheet beside the chart it was compared with, as a version of its own (docs/SONG_VERSIONS.md). A song that has both
 * versions has the lead sheet's made again in place. Otherwise the lead sheet's version takes the place the chart had: where the two agree,
 * the chart's row becomes it (so setlists that play the song play it), and the chart a variant of it; where they do not, it is a new row,
 * and the default if the chart was. A chart that is a person's (not SongSelect's, or edited) stays what the song is.
 */
export async function attachLeadSheet(
  db: ChordlessDB,
  chart: SongRecord,
  sheet: LeadSheet
): Promise<AttachedSheet> {
  const own = await db.getScore(chart.uuid)
  const { sheet: existing } = await pairOf(db, chart)
  // (one row with both, from before there were two versions, and the same sheet again: it is as it was until those songs are moved)
  if (!existing && own?.xml === sheet.musicxml) {
    await keepFound(db, chart, sheet)
    return { sheet: chart, made: [] }
  }
  const record = (await db.getChordPro(chart.chordproFileId)) as ChordProRecord
  if (existing) {
    const row = await remakeSheetRow(db, existing, sheet, record.content)
    if (own) await db.deleteScore(chart.uuid)
    await keepFound(db, chart, sheet)
    return { sheet: row, made: [] }
  }
  const agrees = sheet.derived.proposal !== 'two-rows'
  const isImport = chart.importSource === SONGSELECT && record.base === undefined
  if (agrees && isImport) {
    const rows = await takeRowForSheet(db, chart, sheet, record.content)
    return { sheet: rows.sheet, made: [rows.chart] }
  }
  const row = await addSheetRow(db, chart, sheet, record.content, isImport && chart.isDefault)
  if (own) await db.deleteScore(chart.uuid)
  await keepFound(db, chart, sheet)
  return { sheet: row, made: [row] }
}
