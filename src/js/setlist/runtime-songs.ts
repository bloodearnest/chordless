/**
 * A setlist as it is shown: each of its songs parsed, in the key and tempo the
 * setlist has for it. (The setlist stores only the song's id and what differs:
 * its key, tempo and any edits to the chart.)
 */

import type { PitchId } from '../chart/instrument-pitch.ts'
import { type NashvilleMinor, transposeSong } from '../chart/transpose.ts'
import type {
  Badge,
  ParsedChart,
  Setlist,
  SetlistEntry,
  SongWithContent,
  TempoInput,
} from '../data-types.ts'
import type { ChordlessDB } from '../db.ts'
import { songNotHere, songOfEntry } from '../library/song-read.ts'
import { isSongSelects } from '../library/song-source.ts'
import { badgeOf } from '../library/version-views.ts'
import { getNashvilleMinor } from '../settings/preferences.ts'
import { t } from '../text.ts'

/**
 * A song of a setlist as the page works with it (see buildRuntimeSongs).
 */
export interface RuntimeSong {
  missing?: boolean
  ccliNumber?: string | null
  title: string
  /** Its chart, in the key it is in now */
  parsed: ParsedChart
  /** What the detector found between its chart and its lead sheet (docs/DERIVED_CHARTS.md) */
  detection?: Record<string, unknown> | null
  /** The song's form (docs/RECONCILE.md): its sections and the structures a leader can set this song's from */
  form?: Record<string, unknown> | null
  /** Its position in the setlist */
  songIndex: number
  metadata: {
    title?: string
    key?: string
    time?: string
    tempo: number | null
    tempoNote: string
    timeSignature: string | null | undefined
    [directive: string]: string | number | null | undefined
  }
  /** The key the chart is written in; never changes */
  originalKey: string | null
  currentKey: string | undefined
  currentBPM: number | null
  currentCapo: number
  /** The instrument pitch this song has of its own (docs/PERSONAL_LAYER.md), or null: its setlist's, or the device's */
  currentPitch: PitchId | null
  songId: string
  /** Which version of the song this is: the stored song's label */
  variantLabel: string | null
  /** Where that version is from: its source, and whether it is SongSelect's or made from what is */
  importSource: string
  badge: Badge | null
  sourceText: string
  /** Kept to make the song's model */
  _setlistEntry: SetlistEntry
  _canonicalSong: SongWithContent
}

/**
 * A tempo as written in a chart or stored: 120, "120", "120 (1/8)".
 */
export function parseTempoMetadata(raw: TempoInput): {
  bpm: number | null
  tempoNote: string | null
} {
  if (raw === undefined || raw === null || raw === '') {
    return { bpm: null, tempoNote: null }
  }
  if (typeof raw === 'number') {
    return { bpm: raw, tempoNote: null }
  }
  const str = `${raw}`.trim()
  let tempoNote: string | null = null
  let bpmPart = str
  const parenMatch = str.match(/\(([^)]+)\)/)
  if (parenMatch) {
    tempoNote = parenMatch[1].trim()
    bpmPart = str.replace(/\([^)]*\)/g, '').trim()
  }
  const bpmMatch = bpmPart.match(/-?\d+(?:\.\d+)?/)
  const bpm = bpmMatch ? Number(bpmMatch[0]) : null
  return {
    bpm: Number.isFinite(bpm) ? bpm : null,
    tempoNote,
  }
}

/** Where a song's version is from. One made from another is followed to that, among the song's versions: they are only read for it */
async function badgeOfSong(song: SongWithContent, db: ChordlessDB): Promise<Badge | null> {
  const all =
    song.variantOf && !isSongSelects(song)
      ? await db.getSongVersions(song.id, { includeDeleted: true })
      : []
  return badgeOf(song, false, all)
}

/** What a song sounds like in a setlist: its chart in the key it has there, and its tempo, time and note value */
type PlayedSong = Pick<
  RuntimeSong,
  'parsed' | 'metadata' | 'originalKey' | 'currentKey' | 'currentBPM'
>

interface ChartParser {
  parse: (text: string, minor?: NashvilleMinor) => ParsedChart
}

/**
 * A song as its entry in a setlist has it: the library's chart transposed to the setlist's key, at the setlist's tempo. The one place
 * that works this out, for a setlist being opened and for a song drawn again after its key or tempo changed.
 */
export function songAsPlayed(
  song: SongWithContent,
  entry: SetlistEntry,
  parser: ChartParser
): PlayedSong {
  const minor = getNashvilleMinor()
  const parsed = song.missing ? structuredClone(song.parsed) : parser.parse(song.chordpro, minor)

  // Capture original key from ChordPro file (for transposition reference)
  const originalKey = parsed.metadata.key || null

  // Get target key from setlist (explicit snapshot); an old setlist with none uses the
  // library song's key
  const targetKey = entry.key ?? song.key ?? null
  if (targetKey && targetKey !== originalKey) {
    // (with no key of its own to transpose from, the chart only says the key that was asked for)
    if (originalKey) transposeSong(parsed, originalKey, targetKey, minor)
    parsed.metadata.key = targetKey
  }

  // Get target tempo from setlist (explicit snapshot); same fallback as the key
  const targetTempo = entry.tempo ?? song.tempo ?? null
  if (targetTempo) parsed.metadata.tempo = targetTempo

  // The library song's tempo and time are used where there are any (already parsed), otherwise the chart's
  const inChart = parseTempoMetadata(parsed.metadata.tempo)
  const inLibrary = parseTempoMetadata(song.metadata.tempo)
  // (the setlist's own tempo, if it has one, wins over the library song's)
  const currentBPM = targetTempo ? inChart.bpm : (inLibrary.bpm ?? inChart.bpm)
  const timeSignature = song.metadata.timeSignature || parsed.metadata.time
  let tempoNote = inLibrary.tempoNote || inChart.tempoNote || '1/4'
  // (a quarter note, or none said: the time signature's lower number says what is counted)
  const denominator = tempoNote === '1/4' && timeSignature?.split('/')[1]?.trim()
  if (denominator) tempoNote = `1/${denominator}`

  return {
    parsed,
    metadata: { ...parsed.metadata, tempo: currentBPM, tempoNote, timeSignature },
    originalKey,
    currentKey: parsed.metadata.key,
    currentBPM,
  }
}

/**
 * Each of a setlist's songs as it is played there. There is one for every entry, in the same place: a song that is not on this
 * device is shown by what its entry says of it (its title and CCLI number are kept there for this: docs/DATA_MODEL.md), as the page
 * finds a song's entry by its place, and leaving one out would have an edit change the song next to it.
 *
 * @param options.db the space's database
 * @param options.parser a ChordProParser
 * @returns the songs, as the page works with them
 */
export async function buildRuntimeSongs(
  setlist: Setlist,
  { db, parser }: { db: ChordlessDB; parser: ChartParser }
): Promise<RuntimeSong[]> {
  // Independent reads can overlap. Keep the setlist order even if they finish out of order.
  return Promise.all(
    setlist.songs.map(async entry => {
      let song: SongWithContent
      try {
        song = await songOfEntry(entry, db)
      } catch (error) {
        console.error(
          '[ERROR] Song not found in the local IndexedDB database:',
          entry.songId,
          error
        )
        song = songNotHere(entry)
      }
      const played = songAsPlayed(song, entry, parser)
      const title = played.parsed.metadata.title || `Song ${entry.order + 1}`

      return {
        ...played,
        ...(song.missing ? { missing: true, ccliNumber: song.ccliNumber } : {}),
        ...(song.detection ? { detection: song.detection } : {}),
        ...(song.form ? { form: song.form } : {}),
        title: song.deletedAt || entry.deletedChart ? t('setlist-deleted-song', { title }) : title,
        songIndex: entry.order,
        currentCapo: 0, // Capo is loaded from localStorage in loadState()
        currentPitch: null, // and so is the song's own pitch
        // (its id now, which an entry from before it was merged into another does not have)
        songId: song.id,
        variantLabel: song.variantLabel ?? null,
        importSource: song.importSource,
        badge: await badgeOfSong(song, db),
        sourceText: song.chordpro,
        // Store references needed for model creation
        _setlistEntry: entry,
        _canonicalSong: song,
      }
    })
  )
}
