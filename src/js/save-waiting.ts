/** Saving a song that waited to be imported, with what the person chose in the steps (docs/IMPORT_WIZARD.md) */
import type { ChordProRecord, SongRecord } from './data-types.ts'
import type { ChordlessDB } from './db.ts'
import { pairOf } from './derived-rows.ts'
import type { ImportPreview } from './preview-import.ts'
import { type DuplicateChoice, saveDuplicate, saveNew, sheetVersionOf } from './save-import.ts'
import { readMusicXml } from './score-musicxml-read.ts'
import { type FormDocument, formDocument, isCurrent } from './song-form-document.ts'
import { formOf, partsOf, withEdited } from './song-structures.ts'
import { makeDefault } from './song-versions.ts'

/** Which of a song's two versions one is */
export type VersionName = 'sheet' | 'chart'

export interface ImportChoices {
  /** What to do with a song the library has with another chart: null for one that has nothing to ask */
  known: Exclude<DuplicateChoice, 'use-existing'> | null
  /** The version that is to be the default, where the two differ */
  byDefault: VersionName | null
  /** The order the song is sung in, as the parts of the previewed version's form: null to leave it as it was worked out */
  structure: { of: VersionName; steps: string[] } | null
}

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
async function keepForm(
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

/** Put a song at the end of a setlist, in a key: it is written down even where it is the song's own, as Add Song does, as the library's may change */
export async function addToSetlist(
  db: ChordlessDB,
  setlistId: string,
  song: SongRecord,
  key: string | null
): Promise<void> {
  const saved = await db.updateSetlist(setlistId, setlist => {
    setlist.songs.push({
      order: setlist.songs.length,
      songId: song.id,
      songUuid: song.uuid,
      key,
      tempo: null,
      notes: '',
    })
    setlist.modifiedDate = new Date().toISOString()
  })
  if (!saved) throw new Error('Setlist not found')
}

/**
 * Save a song as it was previewed, and give the version that is now the song, for a setlist or to open, and the one its lead sheet's PDF is
 * to be kept with
 */
export async function saveWaiting(
  db: ChordlessDB,
  { read, chart, sheet }: ImportPreview,
  { known, byDefault, structure }: ImportChoices,
  importUser: string | undefined
): Promise<{ song: SongRecord; pdfOf: SongRecord }> {
  const { existing } = read
  const saved =
    existing && known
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
          known
        )
      : await saveNew(db, read, importUser)
  /* v8 ignore next -- the steps give an answer for every song that has to be asked about */
  if (!saved) throw new Error('What to do with the chart the library has was not chosen')
  // (as they are now: where the two agree the chart's own row has become its lead sheet's version, and the chart has a new one)
  const versions: Partial<Record<VersionName, SongRecord>> = await pairOf(db, sheetVersionOf(saved))
  // (a song of the library that is updated, or given a variant, keeps the default it has)
  const wanted = byDefault && (!existing || known === 'as-original') ? versions[byDefault] : null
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
