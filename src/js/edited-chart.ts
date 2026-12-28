/**
 * A song's chart as a person edits it, as text (docs/CHART_EDITOR.md): what they are given to edit, what cannot be saved, and saving it. An
 * edit of an import makes a variant of it, and leaves the import as it was; an edit of a variant that was made this way changes that variant.
 * The variant has no lead sheet: its text is its one source (docs/SONG_VERSIONS.md). Or only its chords are changed, on its lead sheet: that
 * variant has the sheet, and the chart that goes with it.
 */
import type { SongRecord } from './data-types.ts'
import type { ChordlessDB } from './db.ts'
import { chartOf } from './derived-rows.ts'
import { saveTogether } from './library-draft.ts'
import { ChordProParser, SHEET_PART } from './parser.ts'
import { keepForm } from './save-waiting.ts'
import type { Score } from './score.ts'
import { writeMusicXml } from './score-musicxml.ts'
import { readMusicXml } from './score-musicxml-read.ts'
import { scoreRecord } from './score-record.ts'
import { type SheetChanges, type TracedChart, traceChart } from './sheet-chords.ts'
import { EDITED, EDITED_SHEET, isFromSheet, LEAD_SHEET_SOURCE } from './song-source.ts'
import { formOf, partsOf, withEdited } from './song-structures.ts'
import { chartIdentity, createSong, overwriteSong } from './song-utils.ts'
import { makeDefault, renameVariant } from './song-versions.ts'
import { libraryStructure } from './structure-viewer.ts'
import { getAvailableKeys } from './transpose.ts'

const parser = new ChordProParser()

/** The lines that say which part of the lead sheet a section was made from: they mean nothing in a chart that has none */
const SHEET_PARTS = new RegExp(
  `^[ \\t]*\\{[ \\t]*${SHEET_PART}[ \\t]*:[^}]*\\}[ \\t]*\\r?\\n?`,
  'gim'
)

/** A chart as a person is given it to edit */
export const textToEdit = (chordpro: string): string => chordpro.replace(SHEET_PARTS, '')

/** The key a chart is written in, or none */
export const keyOf = (chordpro: string): string => parser.parse(chordpro).metadata.key ?? ''

/** Whether an edit of this variant changes it: it was made by an edit. Any other is an import, which an edit leaves as it is */
export const isEdited = (song: Pick<SongRecord, 'importSource'>): boolean =>
  song.importSource === EDITED

/** The same of an edit of the chords on its lead sheet */
export const isEditedSheet = (song: Pick<SongRecord, 'importSource'>): boolean =>
  song.importSource === EDITED_SHEET

/** Why a text cannot be saved as a chart of the song: it has no words or chords, it is another song's, or its key is gone */
export type EditProblem = 'empty' | 'identity' | 'key'

export function problemWith(
  { ccliNumber, title }: Pick<SongRecord, 'ccliNumber' | 'title'>,
  before: string,
  text: string
): EditProblem | null {
  const { metadata, sections } = parser.parse(text)
  const hasContent = sections.some(({ lines }) =>
    lines.some(({ segments }) => segments.some(({ chord, lyrics }) => chord || lyrics.trim()))
  )
  if (!hasContent) return 'empty'
  // (the title and the CCLI number say which song a chart is of: another would take the variant to another song)
  const own = { ccliNumber, title }
  const says = chartIdentity(metadata, own)
  const is = chartIdentity({}, own)
  if (says.id !== is.id || says.titleNormalized !== is.titleNormalized) return 'identity'
  // (with no key, it could not be moved to a setlist's)
  if (keyOf(before) && !getAvailableKeys(metadata.key).length) return 'key'
  return null
}

export interface EditChoices {
  /** What the variant is called */
  label: string
  /** Make it the variant the library and a new setlist entry use */
  byDefault: boolean
  /** Who is editing */
  by?: string
}

export interface SavedEdit {
  song: SongRecord
  /** Put everything back as it was. Gives the uuid of the variant there was before */
  undo: () => Promise<string>
}

/**
 * Steps of a song's order as parts of the edited chart: each the section of the same name (the nth of that name), or, where one was
 * renamed and none added or taken out, the one in its place. A step whose section was taken out goes with it. Null where none is left
 */
export function stepsOnto(
  steps: string[],
  before: SongRecord['form'],
  after: SongRecord['form']
): string[] | null {
  const [was, now] = [formOf(before), formOf(after)]
  if (!was || !now) return null
  const parts = partsOf(was).chart
  const edited = partsOf(now).chart
  // (a step of the lead sheet's order is the part of the chart that it is)
  const bound = new Map(
    was.sections.flatMap(({ sheet }) => sheet.map(({ id, part }) => [id, part]))
  )
  const kept = steps.flatMap(step => {
    const at = parts.findIndex(({ id }) => id === (bound.get(step) ?? step))
    const part = parts[at]
    if (!part) return []
    const nth = parts.slice(0, at).filter(({ name }) => name === part.name).length
    const same = edited.filter(({ name }) => name === part.name)[nth]
    return same ?? (parts.length === edited.length ? edited[at] : undefined) ?? []
  })
  return kept.length ? kept.map(({ id }) => id) : null
}

/**
 * Keep what was set for the song apart from its chart: its key and tempo in the library, but for one whose line was edited, and the order it
 * is sung in. (Saving a text takes all of them from it.)
 */
async function keepSet(
  db: ChordlessDB,
  from: SongRecord,
  before: string,
  text: string,
  uuid: string,
  { order: keepsOrder }: { order: boolean }
): Promise<void> {
  const [was, now] = [before, text].map(each => parser.parse(each).metadata)
  await db.updateSong(uuid, song => {
    if (was?.key === now?.key) song.key = from.key
    if (was?.tempo === now?.tempo) song.tempo = from.tempo
    const form = formOf(song.form)
    // (an edited variant's own order was kept as its form was worked out again, by the parts' lasting ids)
    const order = keepsOrder && form && !form.structures.edited && libraryStructure(from.form)
    const steps = order && stepsOnto(order.steps, from.form, song.form)
    if (steps)
      song.form = withEdited(form, steps, { at: new Date().toISOString() }) as unknown as Record<
        string,
        unknown
      >
  })
}

/** What an edit makes of a variant: its text, and its lead sheet where it was that was edited */
interface Edited {
  text: string
  sheet?: Score
}

/** Save an edit, all of it or none: a new variant of the one it was made from, or, of a variant that was made by an edit of the same kind, that one */
async function save(
  library: ChordlessDB,
  uuid: string,
  importSource: typeof EDITED | typeof EDITED_SHEET,
  { label, byDefault, by }: EditChoices,
  edit: (db: ChordlessDB, from: SongRecord) => Promise<Edited>
): Promise<SavedEdit> {
  const { song, was } = await saveTogether(library, async db => {
    const from = await db.getSong(uuid)
    const chart = from && (await db.getChordPro(from.chordproFileId))
    if (!from || !chart) throw new Error(`Song not found: ${uuid}`)
    const before = (await db.getSongVariants(from.id)).find(({ isDefault }) => isDefault)
    const { text, sheet } = await edit(db, from)
    const inPlace = from.importSource === importSource
    const saved = inPlace
      ? await overwriteSong(uuid, text, db)
      : await createSong(
          text,
          {
            // (it is this song, whatever its own number and title would say: an arrangement can have a number of its own)
            id: from.id,
            ccliNumber: from.ccliNumber,
            title: from.title,
            forceNew: true,
            variantOf: uuid,
            variantLabel: label,
            importSource,
            importUser: by,
          },
          db
        )
    const score = await db.getScore(uuid)
    if (sheet && score) {
      const previous = inPlace ? score : undefined
      await db.saveScore(scoreRecord(saved.uuid, writeMusicXml(sheet), score.key, previous))
      // (its sections are the same ones: they keep their ids, and any order a person set)
      await db.updateSong(saved.uuid, stored => {
        stored.form = from.form
      })
    }
    if (saved.variantLabel !== label) await renameVariant(db, saved.uuid, label)
    if (byDefault) await makeDefault(db, saved.uuid)
    await keepForm(db, saved, null)
    await keepSet(db, from, chart.content, text, saved.uuid, { order: !sheet })
    return {
      song: (await db.getSong(saved.uuid)) as SongRecord,
      was: {
        text: inPlace ? chart.content : null,
        score: inPlace && sheet ? score : undefined,
        song: from,
        defaultUuid: byDefault && before?.uuid !== saved.uuid ? before?.uuid : undefined,
      },
    }
  })
  const undo = async () => {
    await saveTogether(library, async db => {
      if (was.defaultUuid) await makeDefault(db, was.defaultUuid)
      if (was.text === null) return
      const put = await overwriteSong(song.uuid, was.text, db)
      const { variantLabel, key, tempo, form } = was.song
      if (put.variantLabel !== variantLabel) await renameVariant(db, song.uuid, variantLabel)
      if (was.score) {
        const { xml, key: sheetKey } = was.score
        await db.saveScore(scoreRecord(song.uuid, xml, sheetKey, await db.getScore(song.uuid)))
      }
      await db.updateSong(song.uuid, stored => {
        Object.assign(stored, { key, tempo, form })
      })
    })
    // (hidden, and not removed: a setlist may have it by now, and keeps its chart)
    if (was.text === null) await library.setSongDeleted(song.uuid, true)
    return uuid
  }
  return { song, undo }
}

/** Save an edited text: the variant has no lead sheet, so one edited from a variant that has is always a new one */
export const saveEdit = (
  library: ChordlessDB,
  uuid: string,
  text: string,
  choices: EditChoices
): Promise<SavedEdit> => save(library, uuid, EDITED, choices, async () => ({ text }))

/**
 * A variant's lead sheet with its chart, to change its chords and words (`TracedChart`): null where it was not made from its sheet, or its chords cannot
 * be found on it
 */
export async function sheetToEdit(db: ChordlessDB, song: SongRecord): Promise<TracedChart | null> {
  if (!isFromSheet(song)) return null
  const xml = (await db.getScore(song.uuid))?.xml
  const score = xml ? readMusicXml(xml) : null
  const text = (await db.getChordPro(song.chordproFileId))?.content
  if (!score || !text) return null
  const versions = await db.getSongVariants(song.id, { includeDeleted: true })
  const first = chartOf(song, versions)
  // (the chart it was compared with is the likeliest to have laid it out)
  const charts = [first, ...versions.filter(each => each !== first && !isFromSheet(each))]
  const texts = await Promise.all(
    charts.map(async each => each && (await db.getChordPro(each.chordproFileId))?.content)
  )
  // (one that was edited is laid out as what it was made from is: with chords and words changed, its own would be laid out another way)
  const others = isEditedSheet(song)
    ? versions.filter(({ importSource }) => importSource === LEAD_SHEET_SOURCE)
    : []
  const sheets = await Promise.all(
    others.map(async ({ uuid }) => readMusicXml((await db.getScore(uuid))?.xml ?? ''))
  )
  return traceChart(
    score,
    text,
    texts.filter(each => each !== undefined),
    [...sheets.filter(each => each !== null), score]
  )
}

/** Save chords and words changed on a lead sheet: a variant that has the sheet, with them in it, and the chart that goes with it */
export const saveOnSheet = (
  library: ChordlessDB,
  uuid: string,
  changes: SheetChanges,
  choices: EditChoices
): Promise<SavedEdit> =>
  save(library, uuid, EDITED_SHEET, choices, async (db, from) => {
    const traced = await sheetToEdit(db, from)
    if (!traced) throw new Error(`The chords of the chart are not on its lead sheet: ${uuid}`)
    const { score, text } = traced.change(changes)
    return { text, sheet: score }
  })
