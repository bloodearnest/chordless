/**
 * A made-up library that looks like a church's: songs from SongSelect with CCLI numbers and copyright lines, charts typed by
 * hand, several variants of one song, lead sheets, songs that were deleted, and setlists that use them, week after week. The
 * text is made from a small vocabulary, so none of it is anyone's.
 *
 * It is for tests that need more than a song or two to behave as a real library does (`docs/TESTING.md`, "Realistic data"):
 * the same seed gives the same library, and the seed is in the failure message.
 *
 * It also says what a library was *as an older build left it* (`PAST_BUILDS`): what a device remembers of the library from
 * when it last agreed with it is made by the build it had then, and a build that hashes differently than the one before
 * makes every song a device has not touched look edited here (5 Dec 2026). `installLibrary(db, library, { as: build })`
 * puts the library on a device the way that build left it, and `moveServerOn` changes the library as other devices and
 * people do while this one is not looking.
 */
import type { ScoreRecord, Setlist, SetlistEntry, SongInput } from '../src/js/data-types.ts'
import type { ChordlessDB } from '../src/js/db.ts'
import { legacyMetadataHash, metadata } from '../src/js/library-song-sync.ts'
import { sha256Hex } from '../src/js/utils/bytes.ts'
import { hashText } from '../src/js/utils/hash.ts'
import type { FakeLibrary } from './library-server-fake.ts'

// ---- a seeded source of choices ----

/** mulberry32: small, and the same on every platform */
export function seeded(seed: number) {
  let state = seed >>> 0
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  const int = (low: number, high: number) => low + Math.floor(next() * (high - low + 1))
  const pick = <T>(items: readonly T[]): T => items[int(0, items.length - 1)]
  const chance = (probability: number) => next() < probability
  const uuid = () => {
    const hex = Array.from({ length: 32 }, () => int(0, 15).toString(16)).join('')
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20)}`
  }
  return { next, int, pick, chance, uuid }
}
type Source = ReturnType<typeof seeded>

// ---- what a library is made of ----

const OPENERS = ['Holy', 'Mighty', 'Faithful', 'Gentle', 'Rising', 'Ancient', 'Living', 'Endless', 'Humble', 'Radiant'] // biome-ignore format: one line
const NOUNS = ['river', 'mercy', 'kingdom', 'fire', 'morning', 'anchor', 'promise', 'shepherd', 'harvest', 'lantern', 'mountain', 'covenant'] // biome-ignore format: one line
const VERBS = ['carries', 'calls', 'restores', 'shines on', 'goes before', 'holds', 'sings over', 'is near to'] // biome-ignore format: one line
const PEOPLE = ['us', 'me', 'all the earth', 'the lost', 'every nation', 'the weary', 'our children'] // biome-ignore format: one line
const AUTHORS = ['A. Marsh', 'J. Okafor, L. Brandt', 'S. Lindqvist, R. Ames, D. Ito', 'M. Calloway', 'T. Vega'] // biome-ignore format: one line
const PUBLISHERS = ['Harbour Light Music', 'Northgate Songs (admin. by Example Publishing)', 'Low Tide Publishing', 'Stonebridge Worship'] // biome-ignore format: one line
const KEYS = ['C', 'D', 'E', 'F', 'G', 'A', 'Bb', 'Eb', 'Ab', 'B'] as const
const CHORDS: Record<string, string[]> = {
  C: ['C', 'F', 'G', 'Am'],
  D: ['D', 'G', 'A', 'Bm'],
  E: ['E', 'A', 'B', 'C#m'],
  F: ['F', 'Bb', 'C', 'Dm'],
  G: ['G', 'C', 'D', 'Em'],
  A: ['A', 'D', 'E', 'F#m'],
  Bb: ['Bb', 'Eb', 'F', 'Gm'],
  Eb: ['Eb', 'Ab', 'Bb', 'Cm'],
  Ab: ['Ab', 'Db', 'Eb', 'Fm'],
  B: ['B', 'E', 'F#', 'G#m'],
}
const TIMES = ['4/4', '4/4', '4/4', '3/4', '6/8'] as const

/** How a song reached the library: what the details hash records as its origin */
const ORIGINS = [
  { source: 'songselect', weight: 6 },
  { source: 'manual', weight: 2 },
  { source: 'songselect-lead-sheet', weight: 1 },
  { source: 'central-library', weight: 1 },
  { source: null, weight: 1 },
] as const

export interface GeneratedSong {
  song: SongInput
  /** The ChordPro text of the chart */
  chart: string
  /** A MusicXML lead sheet, for the songs that have one */
  score: ScoreRecord | null
}

export interface GeneratedLibrary {
  seed: number
  songs: GeneratedSong[]
  setlists: Setlist[]
}

const line = (rng: Source, key: string) => {
  const [one, four, five, six] = CHORDS[key] ?? CHORDS.G
  const words = `${rng.pick(OPENERS)} ${rng.pick(NOUNS)} ${rng.pick(VERBS)} ${rng.pick(PEOPLE)}`.split(' ') // biome-ignore format: one line
  const chords = [one, four, five, six]
  return words.map((word, index) => (index % 2 === 0 ? `[${rng.pick(chords)}]${word}` : word)).join(' ') // biome-ignore format: one line
}

function chartFor(
  rng: Source,
  fields: {
    title: string
    author: string | null
    copyright: string | null
    key: string
    time: string
    tempo: number | null
  }
) {
  // biome-ignore format: one line
  const head = [
    `{title: ${fields.title}}`,
    ...(fields.author ? [`{artist: ${fields.author}}`] : []),
    `{key: ${fields.key}}`,
    `{time: ${fields.time}}`,
    ...(fields.tempo ? [`{tempo: ${fields.tempo}}`] : []),
    ...(fields.copyright ? [`{copyright: ${fields.copyright}}`] : []),
    '',
  ]
  const section = (name: string, lines: number) => [`{comment: ${name}}`, ...Array.from({ length: lines }, () => line(rng, fields.key)), ''] // biome-ignore format: one line
  const verses = rng.int(2, 4)
  const body = [
    ...Array.from({ length: verses }, (_, index) => section(`Verse ${index + 1}`, 4)).flat(),
    ...section('Chorus', rng.int(3, 4)),
    ...(rng.chance(0.3) ? section('Bridge', 4) : []),
  ]
  return [...head, ...body].join('\n')
}

const scoreFor = (uuid: string, key: string, at: string): ScoreRecord => {
  const xml = `<score-partwise version="4.0"><part-list><score-part id="P1"><part-name>Melody</part-name></score-part></part-list><part id="P1"><measure number="1"><attributes><divisions>1</divisions></attributes><note><pitch><step>${key[0]}</step><octave>4</octave></pitch><duration>4</duration></note></measure></part></score-partwise>` // biome-ignore format: one line
  return { uuid, xml, key, createdDate: at, modifiedDate: at, contentHash: hashText(xml) }
}

export interface LibraryShape {
  /** How many songs (variants are among them) */
  songs?: number
  /** How many weeks of setlists */
  weeks?: number
}

/** A library of the church's kind: see the top of the file. The same seed gives the same one. */
export function generateLibrary(seed: number, shape: LibraryShape = {}): GeneratedLibrary {
  const rng = seeded(seed)
  const wanted = shape.songs ?? 40
  const weeks = shape.weeks ?? 12
  const importedAt = '2026-09-01T10:00:00.000Z'
  const songs: GeneratedSong[] = []
  const titles = new Set<string>()
  while (songs.length < wanted) {
    const title = `${rng.pick(OPENERS)} ${rng.pick(NOUNS)}${rng.chance(0.3) ? ` of ${rng.pick(NOUNS)}` : ''}`
    if (titles.has(title)) continue
    titles.add(title)
    const origin = weighted(rng, ORIGINS)
    const fromSongSelect = origin === 'songselect' || origin === 'songselect-lead-sheet'
    const ccli = fromSongSelect ? String(rng.int(1000000, 7999999)) : null
    const key = rng.pick(KEYS)
    const time = rng.pick(TIMES)
    const tempo = rng.chance(0.8) ? rng.int(60, 140) : null
    const author = rng.chance(0.85) ? rng.pick(AUTHORS) : null
    const copyright = fromSongSelect ? `${rng.int(1998, 2025)} ${rng.pick(PUBLISHERS)}` : null
    const id = ccli ? `ccli-${ccli}` : `title-${title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`
    const uuid = rng.uuid()
    const base: SongInput = {
      uuid,
      id,
      variantOf: null,
      isDefault: true,
      variantLabel: songs.length % 5 === 0 ? 'Original' : '',
      chordproFileId: `chordpro-${uuid}`,
      ccliNumber: ccli,
      title,
      titleNormalized: title.toLowerCase().replace(/[^a-z0-9]/g, ''),
      author,
      copyright,
      key,
      originalKey: key,
      tempo,
      originalTempo: tempo,
      time,
      importDate: importedAt,
      importUser: rng.pick(['Simon Davy', 'Ruth Adeyemi', 'A. Volunteer']),
      importSource: origin ?? undefined,
      sourceUrl: null,
      modifiedDate: importedAt,
      contentHash: '',
      ...(fromSongSelect ? { licence: String(rng.int(100000, 999999)) } : {}),
    } as SongInput
    const chart = chartFor(rng, { title, author, copyright, key, time, tempo })
    songs.push({
      song: { ...base, contentHash: hashText(chart) },
      chart,
      score: origin === 'songselect-lead-sheet' || rng.chance(0.15) ? scoreFor(uuid, key, importedAt) : null, // biome-ignore format: one line
    })
    // A variant of it, in another key, or with a capo
    if (songs.length < wanted && rng.chance(0.2)) {
      const other = rng.pick(KEYS.filter(candidate => candidate !== key))
      const variantUuid = rng.uuid()
      const variantChart = chartFor(rng, { title, author, copyright, key: other, time, tempo })
      songs.push({
        song: {
          ...base,
          uuid: variantUuid,
          variantOf: uuid,
          isDefault: false,
          variantLabel: `Key of ${other}`,
          chordproFileId: `chordpro-${variantUuid}`,
          key: other,
          originalKey: other,
          contentHash: hashText(variantChart),
        },
        chart: variantChart,
        score: null,
      })
    }
  }
  // A few were deleted, and stay in the library until they are cleaned up
  for (const entry of songs) {
    if (rng.chance(0.06)) entry.song = { ...entry.song, deletedAt: '2026-10-20T09:00:00.000Z' }
  }
  // (at least one, so that a library always has what to restore)
  if (!songs.some(entry => entry.song.deletedAt)) {
    const last = songs.at(-1) as GeneratedSong
    last.song = { ...last.song, deletedAt: '2026-10-20T09:00:00.000Z' }
  }

  const live = songs.filter(entry => !entry.song.deletedAt)
  const setlists: Setlist[] = Array.from({ length: weeks }, (_, week) => {
    const date = new Date(Date.UTC(2026, 8, 6 + week * 7)).toISOString().slice(0, 10)
    const chosen = Array.from({ length: rng.int(3, 6) }, () => rng.pick(live))
    // (a song once: the variants of a song share its id, and a setlist's entries are told apart, and merged, by it)
    const once = [...new Map(chosen.map(entry => [entry.song.id, entry])).values()]
    const entries: SetlistEntry[] = once.map((entry, order) => ({
      order,
      songId: entry.song.id,
      songUuid: entry.song.uuid,
      key: rng.chance(0.3) ? rng.pick(KEYS) : null,
      tempo: rng.chance(0.2) ? rng.int(60, 140) : null,
      notes: rng.chance(0.25) ? 'Repeat the chorus twice' : '',
      title: entry.song.title,
      ccli: entry.song.ccliNumber,
      // what the leader writes on the chart for everyone (docs/ANNOTATIONS.md)
      ...(rng.chance(0.2)
        ? {
            annotations: [
              {
                id: `note-${rng.int(1000, 9999)}`,
                anchor: { kind: 'song' },
                body: {
                  kind: 'text',
                  text: rng.pick(['Drop out here', 'Repeat 4 times', 'Band only']),
                },
                modified: '2026-09-01T10:00:00.000Z',
              },
            ],
          }
        : {}),
    })) as SetlistEntry[]
    const at = `${date}T08:00:00.000Z`
    return {
      id: `setlist-${seed}-${week}`,
      date,
      time: '10:30',
      type: 'Church Service',
      name: week % 4 === 3 ? 'Communion' : '',
      songs: entries,
      createdDate: at,
      modifiedDate: at,
    } as Setlist
  })
  return { seed, songs, setlists }
}

function weighted<T extends { source: string | null; weight: number }>(
  rng: Source,
  options: readonly T[]
) {
  // biome-ignore format: one line
  let point = rng.next() * options.reduce((sum, option) => sum + option.weight, 0)
  for (const option of options) {
    point -= option.weight
    if (point <= 0) return option.source
  }
  return options[0].source
}

// ---- how an older build left it ----

/**
 * A build of the app, by what it stored of a song's agreement with the library. Newest last. When a build changes what goes
 * into what a device remembers, add a build here (and keep the old definition, see docs/SYNC_ARCHITECTURE.md): every test
 * that installs a library `as` each build then tries the upgrade from it.
 */
export interface PastBuild {
  name: string
  /** What the build remembered of the details that the library last agreed on (`libraryMetadataHash`) */
  detailsHash: (song: Parameters<typeof metadata>[0]) => Promise<string>
}

export const PAST_BUILDS: PastBuild[] = [
  {
    name: 'before the origin fields (to 4 Dec 2026)',
    detailsHash: song => legacyMetadataHash(metadata(song)),
  },
]

/** The newest build: the one under test, which remembers what the code says it should */
export const CURRENT_BUILD = 'current'

export interface InstallOptions {
  /** The build that last agreed with the library; the current one if none is given */
  as?: PastBuild
}

/**
 * The device's records of the library, and the library's own copy, as when they last agreed. The library is made on the first
 * device it is given to; a later device holds the same, with what it remembers made by the build it is given.
 */
export async function installLibrary(
  db: ChordlessDB,
  library: GeneratedLibrary,
  server: FakeLibrary,
  options: InstallOptions = {}
): Promise<void> {
  for (const { song, chart, score } of library.songs) {
    await db.saveChordPro({ id: song.chordproFileId, content: chart, contentHash: hashText(chart) } as never) // biome-ignore format: one line
    if (score) await db.saveScore(score)
    await db.saveSong(song)
    // (the library has it once: another device that is given the library finds it there, as it would)
    if (!server.songs.has(song.uuid))
      await server.handle('PUT', `/api/libraries/lib1/songs/${song.uuid}`, null, {
        baseVersion: null,
        song: metadata(song as never),
        bundle: { format: 1, chordpro: chart, musicxml: score?.xml ?? null },
        ...(song.deletedAt ? { deleted: true } : {}),
      })
  }
  for (const setlist of library.setlists) await db.saveSetlist(setlist)

  // The device has agreed with the library on all of it: what it remembers of that is made by the build that did it
  for (const { song } of library.songs) {
    const row = server.songs.get(song.uuid)
    if (!row) continue
    const details = options.as ? await options.as.detailsHash(song as never) : await sha256Hex(JSON.stringify(metadata(song as never))) // biome-ignore format: one line
    await db.updateSong(song.uuid, current => {
      current.version = row.version
      current.libraryHash = row.contentHash
      current.libraryMetadataHash = details
      return undefined
    })
  }
}

// ---- what happens to the library while a device is not looking ----

export interface Change {
  uuid: string
  what: 'key' | 'origin' | 'chart' | 'lead-sheet' | 'delete' | 'restore'
}

/**
 * Other devices and people change the library: a key, where a song came from (a lead sheet imported), the chart, a lead
 * sheet added, a deletion. Each goes through the server's own write (`FakeLibrary.handle`), so what is left is what the
 * server would hold. Returns what was done, for the failure message.
 */
export async function moveServerOn(
  server: FakeLibrary,
  seed: number,
  howMany = 6
): Promise<Change[]> {
  const rng = seeded(seed)
  const changes: Change[] = []
  const rows = [...server.songs.values()]
  for (let count = 0; count < howMany && rows.length; count++) {
    // (the first two are on songs that have a real origin, as one from SongSelect has, and are changes of details: the ones a
    // device that has not touched the song must take, however its build hashed them)
    const withOrigin = rows.filter(candidate => candidate.importSource && candidate.importSource !== 'central-library' && !candidate.deletedAt) // biome-ignore format: one line
    const row = count < 2 && withOrigin.length ? rng.pick(withOrigin) : rng.pick(rows)
    const what = count < 2 ? (['key', 'origin'] as const)[count] : rng.pick(['key', 'origin', 'chart', 'lead-sheet', 'delete', 'restore'] as const) // biome-ignore format: one line
    const path = `/api/libraries/lib1/songs/${row.songUuid}`
    const current = server.songs.get(row.songUuid)
    if (!current) continue
    if (what === 'delete' || what === 'restore') {
      const deleted = what === 'delete'
      if (Boolean(current.deletedAt) === deleted) continue
      await server.handle('PATCH', path, null, { deleted, baseVersion: current.version })
    } else {
      const song = {
        songId: current.songId,
        title: current.title,
        ccli: current.ccli,
        key: what === 'key' ? rng.pick(KEYS.filter(candidate => candidate !== current.key)) : current.key, // biome-ignore format: one line
        licence: current.licence,
        isDefault: current.isDefault,
        variantOf: current.variantOf,
        variantLabel: current.variantLabel,
        importSource: what === 'origin' ? (current.importSource === 'manual' ? 'songselect' : 'manual') : current.importSource, // biome-ignore format: one line
      }
      const bundle = {
        ...current.bundle,
        chordpro: what === 'chart' ? `${current.bundle.chordpro}\n{comment: Tag}\n[${current.key ?? 'G'}]Once more` : current.bundle.chordpro, // biome-ignore format: one line
        musicxml: what === 'lead-sheet' ? (current.bundle.musicxml ?? scoreFor(row.songUuid, current.key ?? 'G', 't0').xml) : current.bundle.musicxml, // biome-ignore format: one line
      }
      await server.handle('PUT', path, null, { baseVersion: current.version, song, bundle })
    }
    changes.push({ uuid: row.songUuid, what })
  }
  return changes
}
