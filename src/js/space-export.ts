/**
 * Exporting a space to a zip file, and importing one (docs/SPACES.md, "Export and import").
 * The zip holds what the user would want back: every chart as a `.cho` file, the setlists as JSON,
 * and (only if asked, as they are large) the pad sets. Nothing of the server is in it (no file ids, no
 * share links), so it can be imported into any space, on any account.
 *
 *   manifest.json                what and when, and how much
 *   songs.json                   each chart's record (its identity, variant, key, tempo)
 *   songs/<title>-<id>.cho       each chart's text
 *   scores.json                  each lead sheet's song, and the key it is written in (docs/LEAD_SHEETS.md)
 *   scores/<title>-<id>.lead-sheet.musicxml   each lead sheet's MusicXML, as any notation program reads it
 *   people.json                  who leads the setlists (docs/IDENTITIES.md)
 *   personal.json                what the person keeps for themselves, if asked (src/js/personal-layer.ts)
 *   setlists/<date>-<name>-<id>.json
 *   pads/<set>/<KEY>.mp3
 *
 * An import adds what the space lacks and skips what it has (charts by content, setlists by id),
 * so running it twice adds nothing; it deletes nothing.
 */

import type { ChartEdit, Person, ScoreRecord, Setlist, SongRecord } from './data-types.ts'
import type { ChordlessDB } from './db.ts'
import { adoptLegacyLeader } from './leaders.ts'
import { PAD_FILE_KEYS } from './pad-keys.ts'
import { type PadSet, readPadSetAudio, uploadPadSet } from './pad-set-service.ts'
import { collectPersonalLayer, type PersonalLayer } from './personal-layer.ts'
import { scoreRecord } from './score-record.ts'
import {
  editOf,
  type TransferReport,
  type TransferSource,
  transferSpace,
} from './space-transfer.ts'
import { personContent } from './sync/person-hash.ts'
import { setlistContent } from './sync/setlist-hash.ts'
import type { MemberRole } from './team-roles.ts'
import { t } from './text.ts'
import { shortId } from './ulid.ts'
import { UserError } from './utils/errors.ts'
import { hashText } from './utils/hash.ts'
import { readZip, writeZip, type ZipFile } from './utils/zip.ts'

export const EXPORT_FORMAT = 'chordless-export'
const EXPORT_VERSION = 1

/** What manifest.json says */
export interface ExportManifest {
  format: typeof EXPORT_FORMAT
  version: number
  /** ISO time the export was made */
  created: string
  /** The name of the space it was exported from */
  space: string
  /** (`scores` is not in an export made before lead sheets were) */
  counts: { songs: number; setlists: number; padSets: number; scores?: number }
  /** Whether the file holds the person's own settings and annotations (`personal.json`) */
  personal?: boolean
  /** Whether the file holds the church the library belongs to: its teams and its people (`church.json`) */
  church?: boolean
  /** The pad sets in the file, by name (their files are under `pads/<dir>/`) */
  padSets: { name: string; dir: string }[]
}

/**
 * The church a library belongs to, in an export of it (`church.json`, docs/CHURCHES.md): its details, its teams with their
 * colours and who is on each, and its people with their roles and addresses. Only an admin of the church may make one, as only an
 * admin may read the people, and a file that holds one is to be kept as carefully as the church's own list of people.
 */
export interface ExportChurch {
  name: string
  country: string
  city: string
  postcode: string | null
  ccliLicence: string | null
  teams: { id: string; name: string; colour: string | null; archived: boolean; people: string[] }[]
  members: { id: string; name: string | null; email: string | null; role: MemberRole }[]
}

/** The fields of a chart's record that an export keeps */
type ExportSong = Pick<
  SongRecord,
  | 'uuid'
  | 'id'
  | 'variantOf'
  | 'isDefault'
  | 'variantLabel'
  | 'ccliNumber'
  | 'title'
  | 'titleNormalized'
  | 'author'
  | 'copyright'
  | 'key'
  | 'originalKey'
  | 'tempo'
  | 'originalTempo'
  | 'time'
  | 'importDate'
  | 'importUser'
  | 'importSource'
  | 'sourceUrl'
  | 'modifiedDate'
  | 'deletedAt'
  | 'generator'
  | 'detection'
  | 'form'
  | 'licence'
> & {
  file: string
  /** Of an edited chart: the file of its text before the edit, and that text's hash then (`ChordProRecord`) */
  edited?: { file: string; from: string }
}

/** A lead sheet in an export: the song it is of (by the song's uuid in the file), its key, and its file */
interface ExportScore {
  uuid: string
  key: string | null
  file: string
}

/** An export file read into memory */
export interface SpaceExport {
  manifest: ExportManifest
  songs: SongRecord[]
  chordpro: Map<string, string>
  /** What the edited charts were before the edit, by the same name as the chart in `chordpro` */
  edits: Map<string, ChartEdit>
  /** The lead sheets, by the uuid of the song each is of in `songs` (none in an export from before there were) */
  scores: ScoreRecord[]
  setlists: Setlist[]
  /** The people who lead them (made from the setlists of an export from before there were people) */
  people: Person[]
  /** What the person kept for themselves, when the file holds it */
  personal: PersonalLayer | null
  /** The church the library belongs to, when the file holds it */
  church: ExportChurch | null
  /** The pad sets' audio, read from the zip when asked (they are large) */
  padAudio(dir: string): Promise<Map<string, Uint8Array<ArrayBuffer>>>
}

/** A name that is safe in a file path, and short */
function slug(text: string): string {
  const cleaned = text
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^A-Za-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
  return cleaned || 'untitled'
}

/** A pad set to put in an export: its name and its audio by key */
export interface ExportPadSet {
  name: string
  audio: Map<string, ArrayBuffer | Uint8Array>
}

/** Read pad sets from the server for an export (the user is signed in, and online) */
export async function readPadSetsForExport(padSets: PadSet[]): Promise<ExportPadSet[]> {
  const read: ExportPadSet[] = []
  for (const padSet of padSets)
    read.push({ name: padSet.name, audio: await readPadSetAudio(padSet) })
  return read
}

/**
 * Make the export zip of a space: all its charts and setlists, and the given pad sets (none by
 * default).
 */
export async function createExport(
  db: ChordlessDB,
  spaceName: string,
  padSets: ExportPadSet[] = [],
  now = new Date(),
  includePersonal = false,
  church: ExportChurch | null = null
): Promise<Blob> {
  const files: ZipFile[] = []

  const songs: ExportSong[] = []
  for (const song of await db.getAllSongs({ includeDeleted: true })) {
    const chordpro = await db.getChordPro(song.chordproFileId)
    if (!chordpro) continue
    const name = `songs/${slug(song.title)}-${shortId(song.uuid)}`
    const file = `${name}.cho`
    files.push({ name: file, data: chordpro.content })
    const edit = editOf(chordpro)
    const before = `${name}.before-edit.cho`
    if (edit) files.push({ name: before, data: edit.base })
    songs.push({
      uuid: song.uuid,
      id: song.id,
      variantOf: song.variantOf,
      isDefault: song.isDefault,
      variantLabel: song.variantLabel,
      ccliNumber: song.ccliNumber,
      title: song.title,
      titleNormalized: song.titleNormalized,
      author: song.author,
      copyright: song.copyright,
      key: song.key,
      originalKey: song.originalKey,
      tempo: song.tempo,
      originalTempo: song.originalTempo,
      time: song.time,
      importDate: song.importDate,
      importUser: song.importUser,
      importSource: song.importSource,
      sourceUrl: song.sourceUrl,
      modifiedDate: song.modifiedDate,
      ...(song.deletedAt ? { deletedAt: song.deletedAt } : {}),
      generator: song.generator,
      detection: song.detection,
      form: song.form,
      licence: song.licence,
      file,
      ...(edit ? { edited: { file: before, from: edit.editedFrom } } : {}),
    })
  }

  // (the lead sheets of the songs above: one of a song that has no chart is no use alone)
  const scores: ExportScore[] = []
  const exportedSongs = new Map(songs.map(song => [song.uuid, song]))
  for (const record of await db.getAllScores()) {
    const song = exportedSongs.get(record.uuid)
    if (!song) continue
    const file = `scores/${slug(song.title)}-${shortId(record.uuid)}.lead-sheet.musicxml`
    files.push({ name: file, data: record.xml })
    scores.push({ uuid: record.uuid, key: record.key, file })
  }

  let setlistCount = 0
  const exportedSetlistIds: string[] = []
  for (const setlist of await db.getAllSetlists()) {
    // (a received share is someone else's, kept apart; a deleted setlist is gone)
    if (setlist.deletedAt || setlist.received) continue
    const content = setlistContent(setlist)
    const name = `setlists/${setlist.date}-${slug(setlist.name || setlist.type)}-${shortId(setlist.id)}.json`
    files.push({ name, data: JSON.stringify(content, null, 2) })
    setlistCount++
    exportedSetlistIds.push(setlist.id)
  }

  const padEntries: ExportManifest['padSets'] = []
  for (const padSet of padSets) {
    const dir = `${slug(padSet.name)}-${padEntries.length + 1}`
    padEntries.push({ name: padSet.name, dir })
    for (const key of PAD_FILE_KEYS) {
      const audio = padSet.audio.get(key)
      if (!audio) continue
      files.push({
        name: `pads/${dir}/${key}.mp3`,
        data: new Uint8Array(audio),
        compress: false,
      })
    }
  }

  const personal = includePersonal ? await collectPersonalLayer(db, exportedSetlistIds) : null
  const manifest: ExportManifest = {
    format: EXPORT_FORMAT,
    version: EXPORT_VERSION,
    created: now.toISOString(),
    space: spaceName,
    counts: {
      songs: songs.length,
      setlists: setlistCount,
      padSets: padEntries.length,
      scores: scores.length,
    },
    ...(personal ? { personal: true } : {}),
    ...(church ? { church: true } : {}),
    padSets: padEntries,
  }
  return writeZip(
    [
      { name: 'manifest.json', data: JSON.stringify(manifest, null, 2) },
      { name: 'songs.json', data: JSON.stringify(songs, null, 2) },
      { name: 'scores.json', data: JSON.stringify(scores, null, 2) },
      {
        name: 'people.json',
        data: JSON.stringify((await db.getAllPeople()).map(personContent), null, 2),
      },
      ...(personal ? [{ name: 'personal.json', data: JSON.stringify(personal, null, 2) }] : []),
      ...(church ? [{ name: 'church.json', data: JSON.stringify(church, null, 2) }] : []),
      ...files,
    ],
    now
  )
}

/** The file name to offer for an export */
export function exportFileName(spaceName: string, now = new Date()): string {
  return `chordless-export-${slug(spaceName)}-${now.toISOString().slice(0, 10)}.zip`
}

/** Read an export zip. Throws, with a reason, if it is not one this version can read. */
export async function readExport(file: Blob): Promise<SpaceExport> {
  let zip: Awaited<ReturnType<typeof readZip>>
  try {
    zip = await readZip(file)
  } catch {
    throw new UserError(t('export-not-zip'))
  }
  const byName = new Map(zip.entries.map(entry => [entry.fileName, entry]))
  const text = async (name: string) => {
    const entry = byName.get(name)
    if (!entry) throw new UserError(t('export-entry-missing', { name }))
    return new TextDecoder().decode(await zip.read(entry))
  }

  let manifest: ExportManifest
  try {
    manifest = JSON.parse(await text('manifest.json'))
  } catch (error) {
    // (a file the export lacks is said as it is: what is in the file, but not JSON, is another thing)
    if (error instanceof UserError) throw error
    throw new UserError(t('export-bad-manifest'))
  }
  if (manifest.format !== EXPORT_FORMAT) throw new UserError(t('export-not-export'))
  if (manifest.version > EXPORT_VERSION) {
    throw new UserError(t('export-too-new'))
  }

  const chordpro = new Map<string, string>()
  const edits = new Map<string, ChartEdit>()
  const songs: SongRecord[] = []
  for (const song of JSON.parse(await text('songs.json')) as ExportSong[]) {
    const content = await text(song.file)
    chordpro.set(song.file, content)
    const { file: chordproFileId, edited, ...record } = song
    // (a file that lists the text before an edit but lacks it is read without it: the chart is what matters)
    if (edited && byName.has(edited.file))
      edits.set(song.file, { base: await text(edited.file), editedFrom: edited.from })
    songs.push({
      ...record,
      chordproFileId,
      contentHash: hashText(content),
    })
  }

  // (a file that lists a sheet whose file is not there is read without it: the charts are what matter)
  const scores: ScoreRecord[] = []
  if (byName.has('scores.json')) {
    for (const score of JSON.parse(await text('scores.json')) as ExportScore[]) {
      if (!byName.has(score.file)) continue
      scores.push(scoreRecord(score.uuid, await text(score.file), score.key))
    }
  }

  const setlists: Setlist[] = []
  for (const entry of zip.entries) {
    if (entry.fileName.startsWith('setlists/') && entry.fileName.endsWith('.json')) {
      setlists.push(JSON.parse(await text(entry.fileName)))
    }
  }

  // An export from before there were people names each leader on the setlist
  const peopleEntry = byName.get('people.json')
  const people: Person[] = peopleEntry ? JSON.parse(await text('people.json')) : []
  const leaders = { known: people, added: [] as Person[] }
  const adopted = setlists.map(setlist => adoptLegacyLeader(setlist, leaders))
  people.push(...leaders.added)

  // (what the person kept for themselves: a file that lists it but cannot be read is read without it)
  let personal: PersonalLayer | null = null
  if (byName.has('personal.json')) {
    try {
      personal = JSON.parse(await text('personal.json'))
    } catch {
      personal = null
    }
  }

  // (a church.json that cannot be read is no church: the library is still imported)
  let church: ExportChurch | null = null
  if (byName.has('church.json')) {
    try {
      church = JSON.parse(await text('church.json'))
    } catch {
      church = null
    }
  }

  return {
    manifest,
    personal,
    church,
    songs,
    chordpro,
    edits,
    scores,
    setlists: adopted,
    people,
    async padAudio(dir) {
      const audio = new Map<string, Uint8Array<ArrayBuffer>>()
      for (const key of PAD_FILE_KEYS) {
        const entry = byName.get(`pads/${dir}/${key}.mp3`)
        if (entry) audio.set(key, await zip.read(entry))
      }
      return audio
    },
  }
}

/** What an import reads from */
function sourceOf(exported: SpaceExport): TransferSource {
  return {
    getAllSongs: async () => exported.songs,
    getChordPro: async id => {
      const content = exported.chordpro.get(id)
      return content === undefined ? undefined : { content, ...exported.edits.get(id) }
    },
    getAllSetlists: async () => exported.setlists,
    getAllPeople: async () => exported.people,
    getAllScores: async () => exported.scores,
  }
}

/**
 * Add what an export holds to a space: the charts it lacks (the same chart is never added twice),
 * and the setlists whose ids it lacks, with their ids. Deletes nothing, and can be run again.
 */
export function importIntoSpace(
  exported: SpaceExport,
  destination: ChordlessDB,
  addSetlist?: ChordlessDB['addSetlist']
): Promise<TransferReport> {
  return transferSpace(sourceOf(exported), destination, 'import', addSetlist)
}

/**
 * Put pad sets from an export into the space (the user is signed in). A pad set
 * with the same name as one there replaces it (in a team space, only an admin may: `uploadPadSet`).
 * Returns the names imported.
 */
export async function importPadSets(
  exported: SpaceExport,
  names: string[],
  spaceId: string | null
): Promise<string[]> {
  const imported: string[] = []
  for (const { name, dir } of exported.manifest.padSets) {
    if (!names.includes(name)) continue
    const audio = await exported.padAudio(dir)
    const zip = await writeZip(
      [...audio].map(([key, data]) => ({ name: `${key}.mp3`, data, compress: false }))
    )
    await uploadPadSet(new File([zip], `${name}.zip`), name, undefined, spaceId)
    imported.push(name)
  }
  return imported
}
