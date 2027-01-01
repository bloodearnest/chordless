/**
 * A song's chart as a person edits it, as text (docs/CHART_EDITOR.md): what they are given to edit, what cannot be saved, and saving it. An
 * edit of an import makes a version of it, and leaves the import as it was; an edit of a version that was made this way changes that version.
 * The version has no lead sheet: its text is its one source (docs/SONG_VERSIONS.md). Or only its chords are changed, on its lead sheet: that
 * version has the sheet, and the chart that goes with it.
 */

import { ChordProParser, SHEET_PART } from '../chart/parser.ts'
import { formOf, partsOf, withEdited } from '../chart/song-structures.ts'
import { libraryStructure } from '../chart/structure-viewer.ts'
import { getAvailableKeys } from '../chart/transpose.ts'
import type { ChordProRecord, SongRecord } from '../data-types.ts'
import type { ChordlessDB } from '../db.ts'
import { keepForm } from '../import/save-waiting.ts'
import type { Score } from '../score/score.ts'
import { writeMusicXml } from '../score/score-musicxml.ts'
import { readMusicXml } from '../score/score-musicxml-read.ts'
import { scoreRecord } from '../score/score-record.ts'
import { type SheetChanges, type TracedChart, traceChart } from '../score/sheet-chords.ts'
import { changesIn, withFixes, withoutFixes } from '../score/sheet-fixes.ts'
import { originalSheet } from '../score/sheet-original.ts'
import { sha256Hex } from '../utils/bytes.ts'
import { chartOf } from './derived-rows.ts'
import { saveTogether } from './library-draft.ts'
import { createSong } from './song-add.ts'
import { overwriteSong } from './song-change.ts'
import { chartIdentity } from './song-identity.ts'
import { EDITED, EDITED_SHEET, isFromSheet, LEAD_SHEET_SOURCE } from './song-source.ts'
import { makeDefault, renameVersion } from './song-versions.ts'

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

/** Whether an edit of this version changes it: it was made by an edit. Any other is an import, which an edit leaves as it is */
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
  // (the title and the CCLI number say which song a chart is of: another would take the version to another song)
  const own = { ccliNumber, title }
  const says = chartIdentity(metadata, own)
  const is = chartIdentity({}, own)
  if (says.id !== is.id || says.titleNormalized !== is.titleNormalized) return 'identity'
  // (with no key, it could not be moved to a setlist's)
  if (keyOf(before) && !getAvailableKeys(metadata.key).length) return 'key'
  return null
}

export interface EditChoices {
  /** What the version is called */
  label: string
  /** Make it the version the library and a new setlist entry use */
  byDefault: boolean
  /** Who is editing */
  by?: string
}

export interface SavedEdit {
  song: SongRecord
  /** Put everything back as it was. Gives the uuid of the version there was before */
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
    // (an edited version's own order was kept as its form was worked out again, by the parts' lasting ids)
    const order = keepsOrder && form && !form.structures.edited && libraryStructure(from.form)
    const steps = order && stepsOnto(order.steps, from.form, song.form)
    if (steps)
      song.form = withEdited(form, steps, { at: new Date().toISOString() }) as unknown as Record<
        string,
        unknown
      >
  })
}

/** What an edit makes of a version: its text, and its lead sheet where it was that was edited */
interface Edited {
  text: string
  sheet?: Score
}

/** Save an edit, all of it or none: a new version of the one it was made from, or, of a version that was made by an edit of the same kind, that one */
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
    const before = (await db.getSongVersions(from.id)).find(({ isDefault }) => isDefault)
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
    if (saved.variantLabel !== label) await renameVersion(db, saved.uuid, label)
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
      if (put.variantLabel !== variantLabel) await renameVersion(db, song.uuid, variantLabel)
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

/** Save an edited text: the version has no lead sheet, so one edited from a version that has is always a new one */
export const saveEdit = (
  library: ChordlessDB,
  uuid: string,
  text: string,
  choices: EditChoices
): Promise<SavedEdit> => save(library, uuid, EDITED, choices, async () => ({ text }))

/** A version's lead sheet with its chart, to change its chords and words: as they were before any fix, and the fixes that are in them */
export interface EditableSheet {
  traced: TracedChart
  /** The sheet as it was before them */
  score: Score
  fixes: SheetChanges
}

/** (null where it was not made from its sheet, or its chords cannot be found on it) */
export async function sheetToEdit(
  db: ChordlessDB,
  song: SongRecord
): Promise<EditableSheet | null> {
  if (!isFromSheet(song)) return null
  const sheetOf = async (uuid: string) => {
    const xml = (await db.getScore(uuid))?.xml
    return xml ? readMusicXml(xml) : null
  }
  const now = await sheetOf(song.uuid)
  const chart = await db.getChordPro(song.chordproFileId)
  if (!now || !chart) return null
  const score = withoutFixes(now)
  const versions = await db.getSongVersions(song.id, { includeDeleted: true })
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
  const sheets = await Promise.all(others.map(({ uuid }) => sheetOf(uuid)))
  const traced = traceChart(
    score,
    now.fixes ? (chart.base ?? chart.content) : chart.content,
    texts.filter(each => each !== undefined),
    [...sheets.filter(each => each !== null).map(withoutFixes), score]
  )
  return traced && { traced, score, fixes: changesIn(now) }
}

/** Save chords and words changed on a lead sheet: a version that has the sheet, with them in it, and the chart that goes with it */
export const saveOnSheet = (
  library: ChordlessDB,
  uuid: string,
  changes: SheetChanges,
  choices: EditChoices
): Promise<SavedEdit> =>
  save(library, uuid, EDITED_SHEET, choices, async (db, from) => {
    const { score, text } = (await tracedOf(db, from)).traced.change(changes)
    return { text, sheet: score }
  })

async function tracedOf(db: ChordlessDB, song: SongRecord): Promise<EditableSheet> {
  const sheet = await sheetToEdit(db, song)
  if (!sheet) throw new Error(`The chords of the chart are not on its lead sheet: ${song.uuid}`)
  return sheet
}

/** A song's chart and its lead sheet as they are to be, with the chart it was before a person put it right, if they did */
interface Content {
  text: string
  base?: string | undefined
  xml?: string | undefined
}

/** Put this in the place of what a song has, which is the same song, in the key, tempo and order it was. Gives the way back */
async function putContent(
  library: ChordlessDB,
  uuid: string,
  change: (db: ChordlessDB, song: SongRecord, chart: ChordProRecord) => Promise<Content>
): Promise<SavedEdit> {
  const { song, was } = await saveTogether(library, async db => {
    const from = await db.getSong(uuid)
    const chart = from && (await db.getChordPro(from.chordproFileId))
    if (!from || !chart) throw new Error(`Song not found: ${uuid}`)
    const score = await db.getScore(uuid)
    const { text, base, xml } = await change(db, from, chart)
    await overwriteSong(uuid, text, db)
    const {
      base: _base,
      editedFrom: _from,
      ...plain
    } = (await db.getChordPro(from.chordproFileId)) as ChordProRecord
    await db.saveChordPro(
      base === undefined ? plain : { ...plain, base, editedFrom: await sha256Hex(base) }
    )
    if (score && xml !== undefined) await db.saveScore(scoreRecord(uuid, xml, score.key, score))
    // (its sections are the same ones: they keep their ids, and any order a person set)
    await db.updateSong(uuid, stored => {
      for (const field of ['form', 'variantLabel', 'generator', 'detection'] as const)
        if (field in from) Object.assign(stored, { [field]: from[field] })
    })
    await keepForm(db, from, null)
    await keepSet(db, from, chart.content, text, uuid, { order: false })
    const was = { text: chart.content, base: chart.base, xml: score?.xml }
    return { song: (await db.getSong(uuid)) as SongRecord, was }
  })
  const undo = async () => {
    await putContent(library, uuid, async () => was)
    return uuid
  }
  return { song, undo }
}

/** Put a song right on its lead sheet: these are all the changes of it as it first was, those of before too. It stays the same version */
export const saveFix = (
  library: ChordlessDB,
  uuid: string,
  changes: SheetChanges
): Promise<SavedEdit> =>
  putContent(library, uuid, async (db, song) => {
    const { traced, score } = await tracedOf(db, song)
    const base = traced.change({ chords: [], words: [] }).text
    const changed = traced.change(changes)
    const isFixed = changes.chords.length + changes.words.length > 0
    return {
      text: changed.text,
      base: isFixed ? base : undefined,
      xml: writeMusicXml(withFixes(score, changed)),
    }
  })

/** Put the text of a song right that has no lead sheet */
export const saveTextFix = (library: ChordlessDB, uuid: string, text: string): Promise<SavedEdit> =>
  putContent(library, uuid, async (_db, _song, chart) => {
    const base = chart.base ?? chart.content
    return { text, base: text === base ? undefined : base }
  })

/** Give a song back as it was before it was put right */
export const undoFixes = (library: ChordlessDB, uuid: string): Promise<SavedEdit> =>
  putContent(library, uuid, async (db, _song, chart) => {
    const xml = (await db.getScore(uuid))?.xml
    return { text: chart.base ?? chart.content, xml: xml && originalSheet(xml) }
  })
