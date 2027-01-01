/** Saving a song that waited to be imported, with what the person chose in the steps (docs/IMPORT_WIZARD.md) */
import { licenceOfChart } from '../chart/ccli-licence.ts'
import { type FormDocument, formDocument, isCurrent } from '../chart/song-form-document.ts'
import { formOf, partsOf, songStructures, withEdited } from '../chart/song-structures.ts'
import type { ChordProRecord, SongRecord } from '../data-types.ts'
import type { ChordlessDB } from '../db.ts'
import { pairOf } from '../library/derived-rows.ts'
import { saveTogether } from '../library/library-draft.ts'
import { SONGSELECT } from '../library/song-source.ts'
import { makeDefault, reportAs } from '../library/song-versions.ts'
import { readMusicXml } from '../score/score-musicxml-read.ts'
import { appendSong } from '../setlist/setlist-entry.ts'
import { getSpaceById } from '../spaces/space.ts'
import { noteLicence } from '../spaces/space-licence.ts'
import { isAnotherArrangement } from './chart-differs.ts'
import type { ImportPreview } from './preview-import.ts'
import type { ExistingSong, ReadSong } from './read-import.ts'
import {
  type DuplicateChoice,
  saveDuplicate,
  saveNew,
  sheetVersionOf,
  updatesWithoutAsking,
} from './save-import.ts'

/** Which of a song's two versions one is */
export type VersionName = 'sheet' | 'chart'

export interface ImportChoices {
  /** What to do with a song the library has with another chart, or that it is another song than that one: null for one that has nothing to ask */
  known: Exclude<DuplicateChoice, 'use-existing'> | 'separate' | null
  /** What to call the one of two that are both kept that is not the default: the new one, or the library's. Null for the usual name */
  name: string | null
  /** The CCLI number a new version with none of its own is reported as, where the song has more than one. Null for the song's */
  reportedAs: string | null
  /** The version that is to be the default, where that is asked (`asksDefault`) */
  byDefault: VersionName | null
  /** The order the song is sung in, as the parts of the previewed version's form: null to leave it as it was worked out */
  structure: { of: VersionName; steps: string[] } | null
}

/** Whether the library has the song with this very chart */
export const isSameSong = ({ read }: ImportPreview): boolean =>
  read.existing?.comparison.verdict === 'identical'

/** Whether the library has the song without its lead sheet, and this has one: saving it changes the library's, though the charts are the same */
export const addsSheet = ({ read, sheet }: ImportPreview): boolean =>
  sheet !== null && read.existing?.hasSheet === false

/**
 * Whether the answer to "Which should be the default?" is used: for a song that is new, or is to be the original or a song of its own, or whose lead sheet is new
 * to the library. Any other song of the library keeps the default it has
 */
export function takesDefault({ read }: ImportPreview, known: ImportChoices['known']): boolean {
  if (!read.existing || known === 'as-original' || known === 'separate') return true
  return known !== 'as-version' && !read.existing.hasSheet
}

/** Whether a chart is the library's own, brought up to date */
const isUpdate = (existing: ExistingSong, { origin, ccliNumber }: ReadSong): boolean =>
  updatesWithoutAsking({ ...existing, source: origin, ccliNumber })

/** Whether the library has the song with a chart that a person has to choose between */
export function asksKnown(preview: ImportPreview): boolean {
  const { existing } = preview.read
  if (!existing || isSameSong(preview)) return false
  // (what was read from a PDF never takes the place of a chart by itself, docs/PDF_CHARTS.md, nor does one that was found by its words alone)
  if (preview.read.fromPdf || existing.byWords) return true
  return !isUpdate(existing, preview.read)
}

/**
 * What to suggest for a song the library has: to keep a chart from a PDF as a version where it is likely to be another arrangement, and else the library's;
 * and to bring up to date a song that was found by its words, and would be with nothing asked if it had been found by its title.
 * Only what is chosen to begin with: a person can choose any other. Null where nothing is
 */
export function suggestedFor({ read, sheet }: ImportPreview): 'both' | 'skip' | 'update' | null {
  const differences = read.existing?.differences
  if (!read.fromPdf && read.existing?.byWords && isUpdate(read.existing, read)) return 'update'
  // (its lead sheet is worth having, whatever its chart is: SongSelect's own two PDFs)
  if (!differences || (sheet && !read.existing?.hasSheet)) return null
  return isAnotherArrangement(differences) ? 'both' : 'skip'
}

/**
 * Whether a person is asked which version should be the default: where the two differ, or the lead sheet may have been read wrong, and both are kept (SongSelect's always
 * are: a chart of somebody's own that agrees with its lead sheet becomes one version with it)
 */
export const asksDefault = ({ differ, faults, read }: ImportPreview): boolean =>
  differ || (faults.length > 0 && read.origin === SONGSELECT)

/**
 * Why a song is for a person to look at before it is saved: a chart from a PDF with lines that may be wrong, or one with no sections, the library's own copy, a lead
 * sheet that differs, or one that may have been read wrong, or an order that may be wrong
 */
export type Look = 'unsure' | 'sections' | 'known' | 'differ' | 'faults' | 'order'

/** Why a song should be looked at, or null for one that can be saved as it is */
export function lookAt(preview: ImportPreview): Look | null {
  if (preview.unnamed) return 'sections'
  if (isSameSong(preview)) return null
  if (asksKnown(preview)) return 'known'
  if (preview.unsure.length) return 'unsure'
  if (preview.differ) return 'differ'
  if (preview.faults.length) return 'faults'
  // (an order guessed from a chart alone is saved as the guess it is, and is shown to nobody until someone has checked it)
  const structures = songStructures(preview.sheet?.form)?.structures ?? []
  return structures.some(({ isDefault, sure }) => isDefault && !sure) ? 'order' : null
}

/** What is chosen for a song that nothing is asked of */
export const nothingAsked = (preview: ImportPreview): ImportChoices => ({
  known: preview.read.existing && !isSameSong(preview) ? 'update' : null,
  name: null,
  reportedAs: null,
  byDefault: null,
  structure: null,
})

/** Steps as the parts of another form of the same text: a form that is worked out again gives its parts new ids, in the same order */
export function stepsIn(from: FormDocument, to: FormDocument, steps: string[]): string[] | null {
  const partsIn = (form: FormDocument) => {
    const { chart, sheet } = partsOf(form)
    return [...chart, ...sheet]
  }
  const [before, after] = [partsIn(from), partsIn(to)]
  const moved = steps.map(step => {
    const at = before.findIndex(part => part.id === step)
    const part = after[at]
    return part && part.name === before[at]?.name ? part.id : null
  })
  return moved.every(id => id !== null) ? moved : null
}

/** Work out the order a saved version is sung in, and keep it with the version, with the one the person checked */
export async function keepForm(
  db: ChordlessDB,
  version: SongRecord,
  checked: { form: FormDocument; steps: string[] } | null
): Promise<void> {
  const { content: text } = (await db.getChordPro(version.chordproFileId)) as ChordProRecord
  const xml = (await db.getScore(version.uuid))?.xml ?? null
  const score = xml === null ? null : readMusicXml(xml)
  const song = (await db.getSong(version.uuid)) as SongRecord
  const previous = formOf(song.form)
  if (!checked && (await isCurrent(previous, text, xml))) return
  // (`previous` gives its parts the ids they had)
  const form = await formDocument(text, score && xml ? { score, musicxml: xml } : null, {
    previous,
  })
  const steps = checked && stepsIn(checked.form, form, checked.steps)
  const kept = steps ? withEdited(form, steps, { at: new Date().toISOString() }) : form
  await db.updateSong(version.uuid, stored => {
    stored.form = kept as unknown as Record<string, unknown>
    stored.modifiedDate = new Date().toISOString()
  })
}

/** A chart from SongSelect carries the church's CCLI licence number: a space that has none takes it, for its records (docs/CCLI.md) */
async function noteLicenceOf({ read }: ImportPreview, spaceId: string): Promise<void> {
  const licence = read.origin === SONGSELECT && licenceOfChart(read.chordproText)
  const space = licence ? await getSpaceById(spaceId) : undefined
  if (licence && space) await noteLicence(space, licence)
}

/**
 * Put songs at the end of a setlist, each in a key: it is written down even where it is the song's own, as Add Song does, as the library's
 * may change. All of them are added, or none
 */
export async function addToSetlist(
  db: ChordlessDB,
  setlistId: string,
  songs: { song: SongRecord; key: string | null }[]
): Promise<void> {
  const saved = await db.updateSetlist(setlistId, setlist => {
    for (const { song, key } of songs) appendSong(setlist, song, { key })
    setlist.modifiedDate = new Date().toISOString()
  })
  if (!saved) throw new Error('Setlist not found')
}

/**
 * Save a song as it was previewed: the ChordPro, the lead sheet, which is the default, and the order, all of it or none. Gives the version that is now the song, for a setlist or to open, and the one its lead sheet's PDF is
 * to be kept with
 */
export async function saveWaiting(
  library: ChordlessDB,
  preview: ImportPreview,
  choices: ImportChoices,
  importUser: string | undefined
): Promise<SavedWaiting> {
  // (the page asks for them first: this is so that no way to save a song can leave it out)
  if (preview.unnamed) throw new Error('This chart has no sections')
  const saved = await saveTogether(library, draft => saveIn(draft, preview, choices, importUser))
  // (it is saved: that this could not be noted does not make it not so)
  await noteLicenceOf(preview, library.spaceId).catch(error =>
    console.warn('[Import] Could not note the licence number:', error)
  )
  return saved
}

interface SavedWaiting {
  song: SongRecord
  pdfOf: SongRecord
}

async function saveIn(
  db: ChordlessDB,
  preview: ImportPreview,
  { known, name: called, reportedAs, byDefault, structure }: ImportChoices,
  importUser: string | undefined
): Promise<SavedWaiting> {
  const { read, chart, sheet } = preview
  const { existing } = read
  const saved =
    existing && known && known !== 'separate'
      ? await saveDuplicate(
          db,
          {
            song: existing.song,
            chart: existing.chart,
            chordproText: read.chordproText,
            existingText: existing.text,
            comparison: existing.comparison,
            notes: read.notes,
            sheetScore: read.sheet,
            source: read.origin,
            importUser,
          },
          known,
          called ?? undefined
        )
      : await saveNew(db, read, importUser, { separate: known === 'separate' })
  /* v8 ignore next -- the steps give an answer for every song that has to be asked about */
  if (!saved) throw new Error('What to do with the chart the library has was not chosen')
  if (reportedAs) await reportAs(db, saved.chart.uuid, reportedAs)
  // (as they are now: where the two agree the chart's own row has become its lead sheet's version, and the chart has a new one)
  const versions: Partial<Record<VersionName, SongRecord>> = await pairOf(db, sheetVersionOf(saved))
  // (a lead sheet's version has the CCLI number of the chart it came with, which may have been replaced by another)
  const { chart: ofChart, sheet: ofSheet } = versions
  if (ofChart && ofSheet && ofChart.ccliNumber !== ofSheet.ccliNumber)
    await db.updateSong(ofSheet.uuid, song => {
      song.ccliNumber = ofChart.ccliNumber
    })
  // (a new version that differs from its lead sheet is two, and the name is of both: which is which is said beside it)
  if (called && known === 'as-version' && ofSheet && ofChart?.versionLabel === called)
    await db.updateSong(ofSheet.uuid, song => {
      song.versionLabel = called
    })
  const wanted = byDefault && takesDefault(preview, known) ? versions[byDefault] : null
  if (wanted && !(await db.getSong(wanted.uuid))?.isDefault) await makeDefault(db, wanted.uuid)

  const previews = { chart, sheet }
  for (const name of ['chart', 'sheet'] as const) {
    const version = versions[name]
    const form = previews[name]?.form
    if (!version || !form) continue
    const steps = structure?.of === name ? structure.steps : null
    await keepForm(db, version, steps && { form, steps })
  }
  const song = wanted ?? saved.song
  // (as it is now: its default and its form have been set since)
  return { song: (await db.getSong(song.uuid)) as SongRecord, pdfOf: sheetVersionOf(saved) }
}
