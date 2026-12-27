/**
 * The versions of a song (docs/SONG_VERSIONS.md): its variants, which one is the default, what each is
 * called, folding one song into another as a variant of it, and deleting a variant. Each change
 * marks the songs it touches as changed, for the next sync to send.
 */

import { ownOf } from './credits.ts'
import type { Setlist, SetlistEntry, SongRecord } from './data-types.ts'
import type { ChordlessDB, SongUsage } from './db.ts'
import { isLeadSheetVersion, pairOf } from './derived-rows.ts'
import { ChordProParser } from './parser.ts'
import { listVersions } from './song-choice.ts'
import { isSongSelects } from './song-source.ts'
import {
  type ChartIdentity,
  moveToIdentity,
  overwriteSong,
  setDefaultVariant,
  versionForEntry,
} from './song-utils.ts'
import { givenName, nameOf, saidOf, UNNAMED } from './variant-name.ts'

/** Songs to be replaced by one that is kept: the setlists that used them use it */
export interface Replacement {
  keep: SongRecord
  remove: SongRecord[]
}

/** The details of a song that its chart says, as directives, and another chart can be given */
export const DETAILS = ['artist', 'copyright', 'tempo', 'time'] as const

/** All of them that a chart says: those, and who arranged it, which is the arrangement's own and is never given to another */
const SAID = [...DETAILS, 'arranger'] as const
export type Details = Partial<Record<(typeof SAID)[number], string>>

/** The details a chart gives: who wrote it, its copyright, tempo and time signature */
export function detailsOf(chordpro: string): Details {
  const { metadata } = new ChordProParser().parse(chordpro)
  const found: Details = {}
  for (const name of SAID) {
    const value = String(
      (name === 'artist' ? metadata.artist || metadata.author : metadata[name]) ?? ''
    ).trim()
    if (value) found[name] = value
  }
  return found
}

/** Details as they are compared: the same whatever the spacing and case */
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()

/** The directive that says a detail (who wrote it may be said by `artist` or `author`) */
const directive = (name: (typeof SAID)[number]) =>
  new RegExp(`^\\s*\\{\\s*(?:${name === 'artist' ? 'artist|author' : name})\\s*:.*\\}\\s*$`, 'i')

/**
 * The chart with these details: one it has already is given the new value, one it lacks is added
 * as a directive under the title line (or at the top when there is none)
 */
export function withDetails(chordpro: string, details: Details): string {
  const lines = chordpro.split('\n')
  const added: string[] = []
  for (const name of SAID) {
    if (!details[name]) continue
    const line = `{${name}: ${details[name]}}`
    const at = lines.findIndex(each => directive(name).test(each))
    if (at >= 0) lines[at] = line
    else added.push(line)
  }
  const title = lines.findIndex(line => /^\s*\{\s*title\s*:/i.test(line))
  lines.splice(title + 1, 0, ...added)
  return lines.join('\n')
}

/** The details a song's chart gives (none if it has no chart) */
async function chartDetails(db: ChordlessDB, uuid: string): Promise<Details> {
  const song = await db.getSong(uuid)
  const chart = song && (await db.getChordPro(song.chordproFileId))
  return chart ? detailsOf(chart.content) : {}
}

/**
 * Give a chart the details it lacks from `from`; with `overwrite`, also replace the ones it has
 * that differ. Whether it was changed.
 */
async function giveDetails(
  db: ChordlessDB,
  uuid: string,
  from: Details,
  overwrite: boolean
): Promise<boolean> {
  const song = await db.getSong(uuid)
  const chart = song && (await db.getChordPro(song.chordproFileId))
  if (!song || !chart) return false
  const have = detailsOf(chart.content)
  const changes: Details = {}
  for (const name of DETAILS) {
    const given = from[name]
    if (!given) continue
    const there = have[name]
    if (!there || (overwrite && !same(there, given))) changes[name] = given
  }
  if (!Object.keys(changes).length) return false
  await overwriteSong(uuid, withDetails(chart.content, changes), db)
  return true
}

/** The variants of a song: the default first, then the oldest first */
export async function variantsOf(db: ChordlessDB, songId: string): Promise<SongRecord[]> {
  return (await db.getSongVariants(songId)).sort(
    (a, b) => Number(b.isDefault) - Number(a.isDefault) || a.importDate.localeCompare(b.importDate)
  )
}

/** Make one variant the song's default (the one the library and a new setlist entry use) */
export async function makeDefault(db: ChordlessDB, uuid: string): Promise<void> {
  await setDefaultVariant(uuid, db)
}

/** Change what a variant is called (empty takes its name away) */
export async function renameVariant(
  db: ChordlessDB,
  uuid: string,
  label: string
): Promise<SongRecord> {
  const song = await db.getSong(uuid)
  if (!song) throw new Error(`Song not found: ${uuid}`)
  const now = new Date().toISOString()
  return db.saveSong({
    ...song,
    variantLabel: label.trim() || UNNAMED,
    modifiedDate: now,
    metadataChangedAt: now,
  })
}

/**
 * Fold a song into another as variants of it, for the same song under two ids (a hand-made chart
 * with no CCLI number, and the one with it). Every variant of `fromSongId` takes the identity of
 * `intoSongId` (its id and title, and its CCLI number if it has none of its own); the one that was its default becomes a variant of
 * the other's default, called `label`, else what it was called, else "Alternate". Setlists keep
 * using the same songs. With `fillGaps`, the two defaults share the details (artist, copyright,
 * tempo, time) their charts give: each fills what the other lacks, and one that is there is not
 * changed. But where one is from SongSelect, which is the authority on them, its chart is never
 * changed, and the other is given its details, replacing any that differ.
 */
export async function linkSong(
  db: ChordlessDB,
  fromSongId: string,
  intoSongId: string,
  label = '',
  { fillGaps = true }: { fillGaps?: boolean } = {}
): Promise<void> {
  if (fromSongId === intoSongId) throw new Error('A song cannot be folded into itself')
  const into = await variantsOf(db, intoSongId)
  const from = await variantsOf(db, fromSongId)
  if (!into.length || !from.length) throw new Error('Song not found')
  const target = into[0]
  const now = new Date().toISOString()
  const identity: ChartIdentity = {
    id: target.id,
    ccliNumber: target.ccliNumber,
    title: target.title,
    titleNormalized: target.titleNormalized,
  }
  await moveToIdentity(db, fromSongId, identity, now)
  const wasDefault = from[0]
  const called = label.trim() || givenName(wasDefault) || 'Alternate'
  await db.saveSong({
    ...((await db.getSong(wasDefault.uuid)) as SongRecord),
    isDefault: false,
    variantOf: target.uuid,
    variantLabel: called,
    modifiedDate: now,
    metadataChangedAt: now,
  })
  if (fillGaps) {
    const fromDetails = await chartDetails(db, wasDefault.uuid)
    const intoDetails = await chartDetails(db, target.uuid)
    const fromOfficial = isSongSelects(wasDefault)
    const intoOfficial = isSongSelects(target)
    if (fromOfficial !== intoOfficial) {
      // SongSelect is the authority: its chart is left as it is, and the other is given its details,
      // replacing any that differ
      await giveDetails(
        db,
        fromOfficial ? target.uuid : wasDefault.uuid,
        fromOfficial ? fromDetails : intoDetails,
        true
      )
    } else {
      await giveDetails(db, wasDefault.uuid, intoDetails, false)
      await giveDetails(db, target.uuid, fromDetails, false)
    }
  }
  // (a variant that was set apart from the song's default stays so; only the default hangs on it)
  for (const variant of from.slice(1)) {
    await db.saveSong({
      ...((await db.getSong(variant.uuid)) as SongRecord),
      isDefault: false,
      metadataChangedAt: now,
    })
  }
}

/** What a version has of its own, which the others of its song may not */
export interface OwnDetails {
  ccliNumber: string | null
  arranger: string | null
  /** Whether its chart says the number: one that does not (a chart of somebody's own) is reported as one that does, and a person says which */
  saysNumber: boolean
}

/** A CCLI number that a chart with none of its own can be reported as: one of the song's, with who arranged that */
export type ReportedAs = Pick<OwnDetails, 'arranger'> & { ccliNumber: string }

/**
 * What each version of a song has of its own, by uuid: its CCLI number, and who arranged it, as its chart says (a lead sheet's version, as the chart it
 * came with). A number that is not the chart's is put right, if `mayChange`: until 2026-12-26 a song took the number of another that was imported
 * beside it.
 */
export async function ownDetails(
  db: ChordlessDB,
  versions: SongRecord[],
  mayChange: boolean
): Promise<Map<string, OwnDetails>> {
  const own = new Map<string, OwnDetails>()
  for (const version of versions) {
    const { chart, sheet } = await pairOf(db, version)
    const said = ownOf((await db.getChordPro((chart ?? version).chordproFileId))?.content ?? '')
    const made = sheet?.uuid === version.uuid ? await db.getChordPro(version.chordproFileId) : null
    const ccliNumber = said.ccli ?? version.ccliNumber
    own.set(version.uuid, {
      ccliNumber,
      arranger: said.arranger ?? ownOf(made?.content ?? '').arranger,
      saysNumber: said.ccli !== null,
    })
    if (mayChange && ccliNumber !== version.ccliNumber)
      await db.updateSong(version.uuid, song => {
        song.ccliNumber = ccliNumber
        song.metadataChangedAt = new Date().toISOString()
      })
  }
  return own
}

/** What to call a version of a song: in a list to choose from, and in a sentence (variant-name.ts) */
export type Names = (version: Pick<SongRecord, 'uuid'>) => { name: string; said: string }

/** What to call each of these versions of a song, and no other */
export async function namesOf(db: ChordlessDB, versions: SongRecord[]): Promise<Names> {
  const own = await ownDetails(db, versions, false)
  const all = versions.map(version => ({ ...version, ...own.get(version.uuid) }))
  const names = new Map(
    all.map(each => [each.uuid, { name: nameOf(each, all), said: saidOf(each, all) }])
  )
  return ({ uuid }) => names.get(uuid) as ReturnType<Names>
}

/** The CCLI numbers the charts of a song say, each once, in the order of its versions */
export function numbersOf(own: ReadonlyMap<string, OwnDetails>): ReportedAs[] {
  const numbers = new Map<string, ReportedAs>()
  for (const { ccliNumber, arranger, saysNumber } of own.values())
    if (saysNumber && ccliNumber && !numbers.has(ccliNumber))
      numbers.set(ccliNumber, { ccliNumber, arranger })
  return [...numbers.values()]
}

/** Report a version whose chart has no CCLI number of its own as this one */
export async function reportAs(db: ChordlessDB, uuid: string, ccliNumber: string): Promise<void> {
  await db.updateSong(uuid, song => {
    song.ccliNumber = ccliNumber
    song.metadataChangedAt = new Date().toISOString()
  })
}

/** Hide a version while keeping the chart on the setlists that used it. */
export async function deleteVariant(db: ChordlessDB, uuid: string): Promise<SongRecord> {
  const song = await db.getSong(uuid)
  if (!song) throw new Error(`Song not found: ${uuid}`)
  const others = (await variantsOf(db, song.id)).filter(variant => variant.uuid !== uuid)
  if (!others.length) throw new Error('A song needs at least one version')
  await db.setSongDeleted(uuid, true)
  return others[0]
}

type Shown = Pick<SongRecord, 'uuid' | 'id' | 'key' | 'originalKey' | 'tempo'>

/** The key a song is shown in when nothing else says: its own, else the chart's */
const showsKey = (song: Shown): string | null => song.key || song.originalKey || null

/**
 * A setlist's entry playing `now` instead of `was`, in the key and tempo it showed: an entry with none of its own used those of the
 * song it played, and keeps showing them
 */
export function entryPlaying(entry: SetlistEntry, was: Shown, now: Shown): SetlistEntry {
  return {
    ...entry,
    songUuid: now.uuid,
    songId: now.id,
    key: entry.key || (showsKey(was) !== showsKey(now) ? showsKey(was) : null),
    tempo: entry.tempo ?? (was.tempo !== now.tempo ? was.tempo : null),
  }
}

/** The setlist's entries moved from the removed songs to the one kept, keeping what they showed */
export function moveEntries(
  setlist: Setlist,
  replacements: Replacement[]
): { setlist: Setlist; moved: number } | null {
  const removed = new Map<string, Replacement>()
  for (const group of replacements) {
    for (const record of group.remove) removed.set(record.uuid, group)
  }
  let moved = 0
  const songs = setlist.songs.map((entry): SetlistEntry => {
    const group = removed.get(entry.songUuid)
    if (!group) return entry
    const gone = group.remove.find(record => record.uuid === entry.songUuid) as SongRecord
    moved++
    return entryPlaying(entry, gone, group.keep)
  })
  return moved > 0 ? { setlist: { ...setlist, songs }, moved } : null
}

/**
 * Of the setlists a song is in, those that play a version of it as a person sees it: with those of the chart it stands for, or that stands for
 * it, which is not listed as it says the same (docs/SONG_VERSIONS.md, "Collapsed"). `versions` are all the song's, those deleted too
 */
export function usageOfShown(
  uuid: string,
  usage: SongUsage[],
  versions: SongRecord[]
): SongUsage[] {
  const { behind } = listVersions(versions.filter(({ deletedAt }) => !deletedAt))
  const same = new Set([uuid])
  for (const chart of behind) {
    const sheet = versions.find(
      each =>
        isLeadSheetVersion(each) && (each.uuid === chart.variantOf || each.variantOf === chart.uuid)
    )
    if (sheet && (uuid === chart.uuid || uuid === sheet.uuid)) same.add(chart.uuid).add(sheet.uuid)
  }
  return usage.filter(entry => same.has(versionForEntry(entry, versions)?.uuid ?? ''))
}

/** How many setlists any of these versions of a song is in */
export async function setlistsUsing(db: ChordlessDB, ...uuids: string[]): Promise<number> {
  return (await db.getAllSetlists({ acrossLibrary: true })).filter(setlist =>
    setlist.songs.some(entry => uuids.includes(entry.songUuid))
  ).length
}

/** Hide the only version a song lists, and a chart that is not listed as its lead sheet says the same. Existing setlists keep them. */
export async function deleteOnlyVersion(db: ChordlessDB, uuid: string): Promise<void> {
  const song = await db.getSong(uuid)
  if (!song) throw new Error(`Song not found: ${uuid}`)
  const { listed, behind } = listVersions(await db.getSongVariants(song.id))
  if (listed.length > 1) {
    throw new Error('The song has other versions: delete this one as a version')
  }
  // (the chart first: if the second fails, the song is still there)
  for (const each of [...behind, ...listed]) await db.setSongDeleted(each.uuid, true)
}
