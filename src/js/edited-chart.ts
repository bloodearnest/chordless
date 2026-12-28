/**
 * A song's chart as a person edits it, as text (docs/CHART_EDITOR.md): what they are given to edit, what cannot be saved, and saving it. An
 * edit of an import makes a variant of it, and leaves the import as it was; an edit of a variant that was made this way changes that variant.
 * The variant has no lead sheet: its text is its one source (docs/SONG_VERSIONS.md).
 */
import type { SongRecord } from './data-types.ts'
import type { ChordlessDB } from './db.ts'
import { saveTogether } from './library-draft.ts'
import { ChordProParser, SHEET_PART } from './parser.ts'
import { keepForm } from './save-waiting.ts'
import { EDITED } from './song-source.ts'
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
  uuid: string
): Promise<void> {
  const [was, now] = [before, text].map(each => parser.parse(each).metadata)
  await db.updateSong(uuid, song => {
    if (was?.key === now?.key) song.key = from.key
    if (was?.tempo === now?.tempo) song.tempo = from.tempo
    const form = formOf(song.form)
    // (an edited variant's own order was kept as its form was worked out again, by the parts' lasting ids)
    const order = form && !form.structures.edited && libraryStructure(from.form)
    const steps = order && stepsOnto(order.steps, from.form, song.form)
    if (steps)
      song.form = withEdited(form, steps, { at: new Date().toISOString() }) as unknown as Record<
        string,
        unknown
      >
  })
}

/** Save an edited text, all of it or none: a new variant of the one it was made from, or, of a variant that was made by an edit, that one */
export async function saveEdit(
  library: ChordlessDB,
  uuid: string,
  text: string,
  { label, byDefault, by }: EditChoices
): Promise<SavedEdit> {
  const { song, was } = await saveTogether(library, async db => {
    const from = await db.getSong(uuid)
    const chart = from && (await db.getChordPro(from.chordproFileId))
    if (!from || !chart) throw new Error(`Song not found: ${uuid}`)
    const before = (await db.getSongVariants(from.id)).find(({ isDefault }) => isDefault)
    const inPlace = isEdited(from)
    const saved = inPlace
      ? await overwriteSong(uuid, text, db)
      : await createSong(
          text,
          {
            ccliNumber: from.ccliNumber,
            title: from.title,
            forceNew: true,
            variantOf: uuid,
            variantLabel: label,
            importSource: EDITED,
            importUser: by,
          },
          db
        )
    if (saved.variantLabel !== label) await renameVariant(db, saved.uuid, label)
    if (byDefault) await makeDefault(db, saved.uuid)
    await keepForm(db, saved, null)
    await keepSet(db, from, chart.content, text, saved.uuid)
    return {
      song: (await db.getSong(saved.uuid)) as SongRecord,
      was: {
        text: inPlace ? chart.content : null,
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
