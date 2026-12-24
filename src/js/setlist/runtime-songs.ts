/**
 * A setlist as it is shown: each of its songs parsed, in the key and tempo the
 * setlist has for it. (The setlist stores only the song's id and what differs:
 * its key, tempo and any edits to the chart.)
 */

import type {
  ParsedChart,
  Setlist,
  SetlistEntry,
  SongWithContent,
  TempoInput,
} from '../data-types.ts'
import type { ChordlessDB } from '../db.ts'
import type { PitchId } from '../instrument-pitch.ts'
import { getNashvilleMinor, getStructureViewer } from '../preferences.ts'
import { songOfEntry } from '../song-utils.ts'
import type { Drawing } from '../structure-drawing.ts'
import { drawnOnce, libraryStructure } from '../structure-viewer.ts'
import { reportError } from '../telemetry/telemetry.ts'
import { t } from '../text.ts'
import { type NashvilleMinor, transposeSong } from '../transpose.ts'

/**
 * A song of a setlist as the page works with it (see buildRuntimeSongs).
 */
export interface RuntimeSong {
  missing?: boolean
  ccliNumber?: string | null
  title: string
  /** Its chart, in the key it is in now */
  parsed: ParsedChart
  /**
   * How it is drawn where a leader set its structure in this setlist (docs/RECONCILE.md, "Structures"), or, with the structure viewer
   * on, where its library has one that is known; null: as its chart is written
   */
  drawn: Drawing | null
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
  sourceText: string
  /** Kept to make the song's model */
  _setlistEntry: SetlistEntry
  _canonicalSong: SongWithContent | null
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

/**
 * Parse each of a setlist's songs: its own edited chart if it has one, otherwise the
 * library's, transposed to the setlist's key and given the setlist's tempo. A song
 * missing from the library is left out.
 *
 * @param options.db the space's database
 * @param options.parser a ChordProParser
 * @returns the songs, as the page works with them
 */
export async function buildRuntimeSongs(
  setlist: Setlist,
  {
    db,
    parser,
  }: { db: ChordlessDB; parser: { parse: (text: string, minor?: NashvilleMinor) => ParsedChart } }
): Promise<RuntimeSong[]> {
  const songs: RuntimeSong[] = []

  // Independent reads can overlap. Keep the setlist order even if they finish out of order.
  const charts = await Promise.all(
    setlist.songs.map(async songEntry => {
      try {
        return await songOfEntry(songEntry, db)
      } catch (error) {
        console.error(
          '[ERROR] Song not found in the local IndexedDB database:',
          songEntry.songId,
          error
        )
        return null
      }
    })
  )
  for (const [index, songEntry] of setlist.songs.entries()) {
    const canonicalSong = charts[index]
    if (!canonicalSong) continue
    const sourceText = canonicalSong.chordpro

    // Parse the chordpro
    const minor = getNashvilleMinor()
    const parsed = canonicalSong.missing
      ? structuredClone(canonicalSong.parsed)
      : parser.parse(sourceText, minor)

    // Capture original key from ChordPro file (for transposition reference)
    const originalKey = parsed.metadata.key || null

    // Get target key from setlist (explicit snapshot); an old setlist with none uses the
    // library song's key
    const targetKey = songEntry.key ?? canonicalSong.key ?? null

    // Apply transposition if requested and we have a reference key
    if (targetKey && originalKey && targetKey !== originalKey) {
      transposeSong(parsed, originalKey, targetKey, minor)
      parsed.metadata.key = targetKey
    } else if (targetKey && !originalKey) {
      // Still reflect the requested key in metadata even if we can't transpose
      parsed.metadata.key = targetKey
    }

    // Get target tempo from setlist (explicit snapshot); same fallback as the key
    const targetTempo = songEntry.tempo ?? canonicalSong?.tempo ?? null

    // Apply tempo override
    if (targetTempo) {
      parsed.metadata.tempo = targetTempo
    }

    // Use tempo and time signature from database if available (already parsed), otherwise use ChordPro
    const parsedTempoInfo = parseTempoMetadata(parsed.metadata.tempo)
    let currentBPM = parsedTempoInfo.bpm
    let timeSignature: string | null | undefined = parsed.metadata.time // ChordPro uses 'time'
    let tempoNote = parsedTempoInfo.tempoNote || null
    if (canonicalSong?.metadata) {
      const canonicalTempoInfo = parseTempoMetadata(canonicalSong.metadata.tempo)
      // The setlist's own tempo, if it has one, wins over the library song's
      if (canonicalTempoInfo.bpm !== null && !targetTempo) {
        currentBPM = canonicalTempoInfo.bpm
      }
      timeSignature = canonicalSong.metadata.timeSignature || parsed.metadata.time
      tempoNote = canonicalTempoInfo.tempoNote || tempoNote
    }

    // Derive default tempoNote from time signature denominator if not explicitly set
    if (!tempoNote) {
      tempoNote = '1/4' // Default to quarter notes
    }
    if (timeSignature && (!tempoNote || tempoNote === '1/4')) {
      const [, denominator] = timeSignature.split('/').map(s => s.trim())
      if (denominator) {
        tempoNote = `1/${denominator}`
      }
    }

    const title = parsed.metadata.title || `Song ${songEntry.order + 1}`

    // Create song object for runtime
    songs.push({
      ...(canonicalSong.missing ? { missing: true, ccliNumber: canonicalSong.ccliNumber } : {}),
      ...(canonicalSong.detection ? { detection: canonicalSong.detection } : {}),
      ...(canonicalSong.form ? { form: canonicalSong.form } : {}),
      title:
        canonicalSong.deletedAt || songEntry.deletedChart
          ? t('setlist-deleted-song', { title })
          : title,
      parsed: parsed,
      drawn: null,
      songIndex: songEntry.order,
      metadata: {
        ...parsed.metadata,
        tempo: currentBPM,
        tempoNote: tempoNote,
        timeSignature: timeSignature,
      },
      originalKey: originalKey, // Immutable original
      currentKey: parsed.metadata.key,
      currentBPM: currentBPM,
      currentCapo: 0, // Capo is loaded from localStorage in loadState()
      currentPitch: null, // and so is the song's own pitch
      songId: songEntry.songId,
      variantLabel: canonicalSong.variantLabel ?? null,
      sourceText: sourceText,
      // Store references needed for model creation
      _setlistEntry: songEntry,
      _canonicalSong: canonicalSong,
    })
  }

  await Promise.all(
    songs.map(async song => {
      song.drawn = await drawSong(song, db)
    })
  )
  return songs
}

/**
 * How a song is drawn now, by its structure in the setlist: null where it has none, or cannot be drawn in it exactly. With the
 * structure viewer on (docs/RECONCILE.md, "The structure viewer") a song the leader set none for has the library's, and each section is
 * drawn once
 */
export async function drawSong(song: RuntimeSong, db: ChordlessDB): Promise<Drawing | null> {
  const { songUuid } = song._setlistEntry
  const viewer = getStructureViewer()
  const structure =
    song._setlistEntry.structure ?? (viewer ? libraryStructure(song.form) : undefined)
  if (!structure || song.missing) return null
  try {
    // (loaded for the songs that have one: it reads lead sheets)
    const { drawingOf } = await import('../structure-drawing.ts')
    const drawing = await drawingOf({ ...song, structure }, () => db.getScore(songUuid))
    return drawing && viewer ? { ...drawing, order: drawnOnce(drawing.order) } : drawing
  } catch (error) {
    // (the song is shown as its chart is written: a setlist is never stopped by one song)
    console.error('[Structure] Could not draw a song in its structure:', error)
    reportError(error, { 'chordless.error.where': 'structure.draw' })
    return null
  }
}
