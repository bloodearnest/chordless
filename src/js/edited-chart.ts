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
import { chartIdentity, createSong, overwriteSong } from './song-utils.ts'
import { makeDefault, renameVariant } from './song-versions.ts'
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
    return {
      song: (await db.getSong(saved.uuid)) as SongRecord,
      was: {
        text: inPlace ? chart.content : null,
        label: from.variantLabel,
        defaultUuid: byDefault && before?.uuid !== saved.uuid ? before?.uuid : undefined,
      },
    }
  })
  const undo = async () => {
    await saveTogether(library, async db => {
      if (was.defaultUuid) await makeDefault(db, was.defaultUuid)
      if (was.text === null) return
      const put = await overwriteSong(song.uuid, was.text, db)
      if (put.variantLabel !== was.label) await renameVariant(db, song.uuid, was.label)
      await keepForm(db, put, null)
    })
    // (hidden, and not removed: a setlist may have it by now, and keeps its chart)
    if (was.text === null) await library.setSongDeleted(song.uuid, true)
    return uuid
  }
  return { song, undo }
}
