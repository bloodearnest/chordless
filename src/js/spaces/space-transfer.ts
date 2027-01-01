/**
 * Copying and moving songs and setlists from one space's database to another's (docs/SPACES.md,
 * "Copy and move between spaces"). It works on the local copies only, so it needs no access to
 * either Drive: sync takes what arrives to the destination's server like any other change.
 *
 * Re-runnable: what the destination already has is skipped, so running it again brings across
 * only what is new.
 */

import type {
  ChartEdit,
  Person,
  ScoreRecord,
  Setlist,
  SetlistEntry,
  SongRecord,
} from '../data-types.ts'
import { ChordlessDB } from '../db.ts'
import { addChart, ChartIndex } from '../library/song-add.ts'
import { scoreRecord } from '../score/score-record.ts'
import { sameContent } from '../sync/space-data-records.ts'
import { ulid } from '../ulid.ts'
import { findPerson, resolvePerson } from './leaders.ts'

/**
 * - copy: new setlist ids
 * - move: the ids are kept, and the source's setlist is deleted once it is in the destination
 * - import: the ids are kept and the source is left alone (an export is read from a file)
 */
export type TransferMode = 'copy' | 'move' | 'import'

/** What a transfer reads from: a space's database, or an export file read into memory */
export interface TransferSource {
  getAllSongs(options?: { includeDeleted?: boolean }): Promise<SongRecord[]>
  getChordPro(id: string): Promise<({ content: string } & Partial<ChartEdit>) | undefined>
  getAllSetlists(): Promise<Setlist[]>
  /** The people who lead the setlists */
  getAllPeople(): Promise<Person[]>
  /** The songs' lead sheets (docs/LEAD_SHEETS.md), by the uuid of the song each belongs to; a source with none leaves this out */
  getAllScores?(): Promise<ScoreRecord[]>
  /** Only a move deletes from the source, after checking the setlist has not changed. */
  removeSetlist?(id: string, expected?: Setlist): Promise<unknown>
}

/** What a transfer did, for the user to be told */
export interface TransferReport {
  songsAdded: number
  /** Charts the destination already had */
  songsSkipped: number
  setlistsAdded: number
  /** Setlists the destination already had (the same id for a move, the same content for a copy) */
  setlistsSkipped: number
  /** Setlist entries whose song is not in the source, so they point at nothing in the destination */
  entriesWithoutSong: number
  /** Lead sheets put on songs of the destination that had none (it never replaces one it has) */
  scoresAdded: number
}

export function emptyReport(): TransferReport {
  return {
    songsAdded: 0,
    songsSkipped: 0,
    setlistsAdded: 0,
    setlistsSkipped: 0,
    entriesWithoutSong: 0,
    scoresAdded: 0,
  }
}

/** The text before the edit that a chart is, if it is an edited one */
export function editOf({ base, editedFrom }: Partial<ChartEdit>): ChartEdit | undefined {
  return base !== undefined && editedFrom !== undefined ? { base, editedFrom } : undefined
}

/** A song's uuid in the source, and the uuid of the same chart in the destination */
type SongMap = Map<string, string>

/** Songs with each song's default version before its other versions, so the default stays so */
function defaultsFirst(songs: SongRecord[]): SongRecord[] {
  return [...songs].sort((a, b) => Number(b.isDefault) - Number(a.isDefault))
}

/**
 * Copy songs (all of the source's, or only these uuids) into the destination: the same chart is
 * never added twice (by content hash), and a chart of a song the destination has in another
 * form arrives as a version of it, called `label`, or what it was called. Nothing is changed in the source.
 * @returns the destination's uuid for each source uuid copied or already there
 */
export async function copySongs(
  source: TransferSource,
  destination: ChordlessDB,
  uuids: string[] | null,
  report: TransferReport = emptyReport(),
  label?: string
): Promise<SongMap> {
  const wanted = uuids && new Set(uuids)
  const songs = defaultsFirst(
    (await source.getAllSongs({ includeDeleted: true })).filter(
      song => !wanted || wanted.has(song.uuid)
    )
  )
  const existing = await destination.getAllSongs({ includeDeleted: true })
  const known = new Set(existing.map(song => song.uuid))
  const index = new ChartIndex(existing)
  const map: SongMap = new Map()
  for (const song of songs) {
    const chordpro = await source.getChordPro(song.chordproFileId)
    if (!chordpro) continue
    const added = await addChart(
      destination,
      chordpro.content,
      {
        versionLabel: label ?? (song.versionLabel || 'Copied'),
        // (a copy keeps where the song came from, and when: not that it was copied)
        importSource: song.importSource,
        importDate: song.importDate,
        importUser: song.importUser,
        sourceUrl: song.sourceUrl,
        makeDefault: 'first',
        // (a version with a CCLI number of its own goes with its song)
        id: song.ccliNumber && song.id !== `ccli-${song.ccliNumber}` ? song.id : null,
        title: song.title,
        ccliNumber: song.ccliNumber,
        deletedAt: song.deletedAt,
        generator: song.generator,
        detection: song.detection,
        // (what a leader set of the order it is sung in goes with it: its steps are the chart's parts, and the chart is the same)
        form: song.form,
        licence: song.licence,
        edit: editOf(chordpro),
      },
      index
    )
    map.set(song.uuid, added.uuid)
    if (known.has(added.uuid)) {
      report.songsSkipped++
      continue
    }
    known.add(added.uuid)
    report.songsAdded++
    // The library's own key and tempo for the song, saved on it apart from the chart
    if (added.key !== song.key || added.tempo !== song.tempo) {
      await destination.saveSong({ ...added, key: song.key, tempo: song.tempo })
    }
  }
  // (the lead sheets go with their songs, also onto a song the destination already had)
  await copyScores(source, destination, map, report)
  return map
}

/**
 * Put the source's lead sheets on the destination's songs, `songs` saying which destination song each
 * source song is. A song that has a lead sheet already keeps it: nothing is replaced. They are the
 * destination's own records, not on its server until it syncs (a Team's as plain MusicXML, a text-only space).
 */
async function copyScores(
  source: TransferSource,
  destination: ChordlessDB,
  songs: SongMap,
  report: TransferReport
): Promise<void> {
  for (const record of (await source.getAllScores?.()) ?? []) {
    const to = songs.get(record.uuid)
    if (!to || (await destination.getScore(to))) continue
    const { base } = record
    await destination.saveScore({
      ...scoreRecord(to, record.xml, record.key),
      ...(base === undefined ? {} : { base }),
    })
    report.scoresAdded++
  }
}

/** The setlist as the destination gets it: its content, with nothing of the source's storage */
function forDestination(
  setlist: Setlist,
  id: string,
  songs: SongMap,
  leaderId: string | null
): Setlist {
  const entries: SetlistEntry[] = setlist.songs.map(entry => ({
    ...entry,
    songUuid: songs.get(entry.songUuid) ?? entry.songUuid,
  }))
  const { received: _received, version: _version, leaderId: _leaderId, ...content } = setlist
  return { ...content, id, songs: entries, ...(leaderId ? { leaderId } : {}) }
}

/**
 * Who leads in the destination: the person there for a leader of the source, by email, else by
 * name, else made (people are the space's own, so an id is never carried across: docs/IDENTITIES.md).
 * `save()` stores the people made so far.
 */
async function leaderMapper(source: TransferSource, destination: ChordlessDB) {
  const sourcePeople = await source.getAllPeople()
  const destinationPeople = await destination.getAllPeople()
  const made: Person[] = []
  const mapped = new Map<string, string>()
  const map = (leaderId: string | null | undefined): string | null => {
    const person = resolvePerson(sourcePeople, leaderId)
    if (!person) return null
    const cached = mapped.get(person.id)
    if (cached) return cached
    const there =
      person.emails
        .map(email => findPerson([...destinationPeople, ...made], { email }))
        .find(Boolean) ?? findPerson([...destinationPeople, ...made], { name: person.name })
    let id = there?.id
    if (!id) {
      const created: Person = {
        id: ulid(),
        name: person.name,
        emails: person.emails,
        modifiedDate: new Date().toISOString(),
      }
      made.push(created)
      id = created.id
    }
    mapped.set(person.id, id)
    return id
  }
  map.save = async () => {
    await destination.addPeople(made)
  }
  return map
}

/** Whether two setlists are the same event with the same songs, whatever their ids */
function sameSetlist(a: Setlist, b: Setlist): boolean {
  const key = (setlist: Setlist) =>
    JSON.stringify([
      setlist.date,
      setlist.time,
      setlist.type,
      setlist.name,
      setlist.songs.map(entry => [entry.songUuid, entry.key]),
    ])
  return key(a) === key(b)
}

/**
 * Copy or move setlists (all of the source's, or only these ids), with the songs they use.
 * - copy: new ids, and a setlist the destination has already (same event, same songs) is skipped
 * - move: the ids are kept, a setlist whose id the destination has is skipped, and the source's
 *   copy (with this device's state for it) is deleted once it is in the destination;
 */
export async function transferSetlists(
  source: TransferSource,
  destination: ChordlessDB,
  ids: string[] | null,
  mode: TransferMode,
  report: TransferReport = emptyReport()
): Promise<TransferReport> {
  return transfer(source, destination, ids, mode, report, false)
}

async function transfer(
  source: TransferSource,
  destination: ChordlessDB,
  ids: string[] | null,
  mode: TransferMode,
  report: TransferReport,
  allSongs: boolean,
  addSetlist: ChordlessDB['addSetlist'] = setlist => destination.addSetlist(setlist)
): Promise<TransferReport> {
  const wanted = ids && new Set(ids)
  const setlists = (await source.getAllSetlists()).filter(
    setlist => !setlist.deletedAt && (!wanted || wanted.has(setlist.id)) && !setlist.received
  )
  const uuids = new Set(setlists.flatMap(setlist => setlist.songs.map(entry => entry.songUuid)))
  const songs = await copySongs(source, destination, allSongs ? null : [...uuids], report)

  const existing = await destination.getAllSetlists()
  const leaders = await leaderMapper(source, destination)
  for (const setlist of setlists) {
    for (const entry of setlist.songs) {
      if (!songs.has(entry.songUuid)) report.entriesWithoutSong++
    }
    const made = forDestination(
      setlist,
      mode === 'copy' ? ulid() : setlist.id,
      songs,
      leaders(setlist.leaderId)
    )
    const alreadyThere =
      mode !== 'copy'
        ? existing.find(other => other.id === made.id)
        : existing.find(other => sameSetlist(other, made))
    if (alreadyThere) {
      report.setlistsSkipped++
      if (
        mode === 'move' &&
        !(source instanceof ChordlessDB && source.dbName === destination.dbName) &&
        alreadyThere.teamId === destination.teamId &&
        sameContent(alreadyThere, { ...made, teamId: destination.teamId })
      ) {
        await source.removeSetlist?.(setlist.id, setlist)
      }
      continue
    }
    await leaders.save()
    const added = await addSetlist(made)
    if (!added) {
      report.setlistsSkipped++
      continue
    }
    existing.push(made)
    report.setlistsAdded++
    // (a source that cannot delete, an export file, keeps it: only a space's database is moved from)
    if (mode === 'move') await source.removeSetlist?.(setlist.id, setlist)
  }
  return report
}

/**
 * A whole space into another: its setlists and every song of it, including the songs no
 * setlist uses. Copy or move (a move moves the setlists; songs are always copied, as a song
 * deleted from a synced library would come back, see docs/SYNC_ARCHITECTURE.md).
 */
export async function transferSpace(
  source: TransferSource,
  destination: ChordlessDB,
  mode: TransferMode,
  addSetlist?: ChordlessDB['addSetlist']
): Promise<TransferReport> {
  return transfer(source, destination, null, mode, emptyReport(), true, addSetlist)
}

/** How much of something a space holds: its count, and about how many bytes it is */
export interface Amount {
  count: number
  bytes: number
}

/** What a space holds that can be brought into another */
export interface Contents {
  songs: Amount
  setlists: Amount
}

/** The setlists that are the space's own to bring: not deleted, not received by a share link */
const bringable = (setlist: Setlist): boolean => !setlist.deletedAt && !setlist.received

/**
 * What there is to bring from a space, and how big it is (the charts' text, the setlists' JSON). A song is counted once, with
 * the size of all its versions: each version is a record of its own, with the song's id.
 */
export async function contentsOf(source: TransferSource): Promise<Contents> {
  const songs: Amount = { count: 0, bytes: 0 }
  const counted = new Set<string>()
  for (const song of await source.getAllSongs()) {
    const chordpro = await source.getChordPro(song.chordproFileId)
    if (!chordpro) continue
    counted.add(song.id)
    songs.bytes += new Blob([chordpro.content]).size
  }
  songs.count = counted.size
  const setlists: Amount = { count: 0, bytes: 0 }
  for (const setlist of (await source.getAllSetlists()).filter(bringable)) {
    setlists.count++
    setlists.bytes += new Blob([JSON.stringify(setlist)]).size
  }
  return { songs, setlists }
}

/** What to bring into a new space (docs/SPACES.md, "Copy and move between spaces") */
export interface Bring {
  songs: boolean
  setlists: boolean
  /**
   * What happens to the setlists. Songs are always copied: a song deleted from a synced library
   * would come back (docs/SYNC_ARCHITECTURE.md), so there is no moving them yet.
   */
  mode: 'copy' | 'move'
}

/**
 * Bring a space's songs and/or setlists into another. The setlists come with the songs they use,
 * whether or not all the songs were asked for. Re-runnable: what is there is skipped.
 */
export function bringAcross(
  source: TransferSource,
  destination: ChordlessDB,
  { songs, setlists, mode }: Bring
): Promise<TransferReport> {
  if (songs && setlists) return transferSpace(source, destination, mode)
  if (setlists) return transferSetlists(source, destination, null, mode, emptyReport())
  if (songs) {
    const report = emptyReport()
    return copySongs(source, destination, null, report).then(() => report)
  }
  return Promise.resolve(emptyReport())
}
