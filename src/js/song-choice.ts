/**
 * The songs a person chooses from, in the library and in a setlist's Add Song (docs/SONG_VERSIONS.md, "Finding a song"): one for each
 * song, whatever versions it has, with those it lists. A search looks in every version and answers with the song. Pure: the lists are
 * given the versions, and show what this says.
 */
import type { SongRecord, SongWithContent } from './data-types.ts'
import { LEAD_SHEET_SOURCE, SONGSELECT, songSource } from './song-source.ts'
import { filterSongs, normalizeTerm } from './utils/song-filter.ts'
import { badgeOf, differs } from './version-views.ts'

type Version = Pick<
  SongRecord,
  'uuid' | 'isDefault' | 'variantOf' | 'importSource' | 'detection'
> & { missing?: boolean; lastUsed?: string | null }

/** Whether a lead sheet's version stands for this SongSelect chart: the detector compared the two and found no difference */
function standsFor(sheet: Version, chart: Version): boolean {
  if (songSource(sheet.importSource) !== LEAD_SHEET_SOURCE || sheet.missing) return false
  if (sheet.variantOf !== chart.uuid && chart.variantOf !== sheet.uuid) return false
  const found = [sheet.detection, chart.detection].filter(each => each != null)
  return found.length > 0 && !found.some(differs)
}

/**
 * The versions of a song that are listed, the default first and then the most recently used (never used last), and those behind them: a SongSelect chart whose lead sheet says the same
 * (docs/SONG_VERSIONS.md, "Collapsed"). A chart that is the song's default is always listed.
 */
export function listVersions<T extends Version>(versions: T[]): { listed: T[]; behind: T[] } {
  const isBehind = (version: T) =>
    !version.isDefault &&
    songSource(version.importSource) === SONGSELECT &&
    versions.some(each => standsFor(each, version))
  const ordered = versions.toSorted(
    (a, b) =>
      Number(b.isDefault) - Number(a.isDefault) ||
      (b.lastUsed ?? '').localeCompare(a.lastUsed ?? '')
  )
  return {
    listed: ordered.filter(version => !isBehind(version)),
    behind: ordered.filter(isBehind),
  }
}

/** A song as one entry of the list: its default version (or the first that is on this device), with all it lists */
function entryOf(versions: SongWithContent[]): SongWithContent {
  const { listed, behind } = listVersions(versions)
  const shown = listed.find(version => !version.missing) ?? (listed[0] as SongWithContent)
  // (the song was last played when any of its versions was)
  const played = versions
    .flatMap(version => version.lastUsageInfo ?? [])
    .sort((a, b) => b.date.localeCompare(a.date))[0]
  return {
    ...shown,
    lastUsageInfo: played,
    badge: badgeOf(shown, false, versions),
    versions: { listed, behind, found: [] },
  }
}

interface Songs {
  songs: SongWithContent[]
  /** The song each version is of */
  of: Map<SongWithContent, SongWithContent>
}

/** The songs of a list of versions last asked for: typing goes on searching the same list */
const known = new WeakMap<SongWithContent[], Songs>()

function songsIn(versions: SongWithContent[]): Songs {
  const kept = known.get(versions)
  if (kept) return kept
  // (the same song in two spaces is two: each has its own versions)
  const groups = new Map<string, SongWithContent[]>()
  for (const version of versions) {
    const key = JSON.stringify([version.source?.dbId ?? version.spaceId, version.id])
    const group = groups.get(key)
    if (group) group.push(version)
    else groups.set(key, [version])
  }
  const songs: Songs = { songs: [], of: new Map() }
  for (const group of groups.values()) {
    const song = entryOf(group)
    songs.songs.push(song)
    for (const version of group) songs.of.set(version, song)
  }
  known.set(versions, songs)
  return songs
}

/**
 * The songs these versions are of, one each, in the order of the first version of each; with a search, those with a version that
 * matches, the best match first. Each says which version matched best (`foundIn`) and, where only some of them match, which do.
 */
export function findSongs(versions: SongWithContent[], search = ''): SongWithContent[] {
  const { songs, of } = songsIn(versions)
  if (!normalizeTerm(search)) return songs
  const found = new Map<SongWithContent, SongWithContent[]>()
  for (const version of filterSongs(versions, search)) {
    const song = of.get(version) as SongWithContent
    found.set(song, [...(found.get(song) ?? []), version])
  }
  return [...found].map(([song, matches]) => {
    const { listed, behind } = song.versions as NonNullable<SongWithContent['versions']>
    const some = matches.length < listed.length + behind.length
    return {
      ...song,
      foundIn: matches[0] as SongWithContent,
      versions: { listed, behind, found: some ? matches.map(({ uuid }) => uuid) : [] },
    }
  })
}

/**
 * Whether a song of the list has no lead sheet: none of its versions was made from one, and none has notation of its own (`scored`: the
 * uuids of those that do, as a song from before the two were versions). A song shared with this device is not its library's to add to, and
 * of one that is not all on this device it is not known.
 */
export function lacksLeadSheet(song: SongWithContent, scored: ReadonlySet<string>): boolean {
  if (song.source) return false
  const { listed, behind } = song.versions ?? { listed: [song], behind: [] }
  return [...listed, ...behind].every(
    version =>
      !version.missing &&
      !scored.has(version.uuid) &&
      songSource(version.importSource) !== LEAD_SHEET_SOURCE
  )
}

/** The version a song is opened or added as with nothing to ask: the only one it lists. None where there is a choice */
export function onlyVersion(song: SongWithContent): SongWithContent | null {
  const listed = song.versions?.listed ?? [song]
  return listed.length === 1 ? (listed[0] as SongWithContent) : null
}
