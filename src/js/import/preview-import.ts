/**
 * What a song waiting to be imported will be in the library, worked out before anything is saved (docs/IMPORT_WIZARD.md, "The steps"): its
 * versions as `derived-rows.ts` makes them, how they differ, and the order each is sung in. Nothing is written here.
 */
import { hasCcliBumph } from '../chart/ccli-licence.ts'
import { type Fault, likelyFaults } from '../chart/chart-audit.ts'
import { deriveFromLeadSheet } from '../chart/derived-chart.ts'
import { hasSections, stanzasOf, withSections } from '../chart/mark-sections.ts'
import { ChordProParser } from '../chart/parser.ts'
import { type FormDocument, formDocument } from '../chart/song-form-document.ts'
import type { ParsedChart } from '../data-types.ts'
import type { ChordlessDB } from '../db.ts'
import { sheetText } from '../library/derived-rows.ts'
import { SONGSELECT } from '../library/song-source.ts'
import type { Score } from '../score/score.ts'
import { writeMusicXml } from '../score/score-musicxml.ts'
import { readMusicXml } from '../score/score-musicxml-read.ts'
import { readOfMelody } from './lead-sheet.ts'
import { readMarks } from './pdf-chart.ts'
import { type ReadSong, readSong } from './read-import.ts'
import type { WaitingImport } from './song-imports.ts'

const parser = new ChordProParser()

/** A version of the song as it will be: its text, and the order its sections are sung in */
export interface PreviewVersion {
  text: string
  parsed: ParsedChart
  form: FormDocument
}

/** The lead sheet's version, with its music */
export interface PreviewSheet extends PreviewVersion {
  score: Score
  /** The key it is written in */
  key: string
}

export interface ImportPreview {
  /** What was read, for saving it (`save-import.ts`) */
  read: ReadSong
  chart: PreviewVersion
  /** The stanzas of a chart that names no section, for a person to name before it is saved: null for one that has sections */
  unnamed: string[][] | null
  /** The lines of a chart from a PDF that could be read in more than one way, for a person to look at */
  unsure: string[]
  /** Null for a song with no lead sheet that can be sung from */
  sheet: PreviewSheet | null
  /** Whether the two say different things, so that both are listed and one has to be the default */
  differ: boolean
  /** The sections they differ in, by name */
  differing: string[]
  /** What is likely to have been read wrong from the lead sheet, by the ChordPro */
  faults: Fault[]
}

/** Work out what a song will be in a library */
export async function previewImport(
  { import: song, chordpro: waiting, musicxml }: WaitingImport & { chordpro: string },
  db: ChordlessDB
): Promise<ImportPreview> {
  const { chordpro, fromPdf, unsure } = readMarks(waiting)
  const score = musicxml === null ? null : readMusicXml(musicxml)
  const read = await readSong(
    {
      // (its sections marked before anything is read from it, so that what is shown, compared and saved is one text)
      chordproText: withSections(chordpro, score),
      title: song.title,
      ccliNumber: song.ccli,
      // (a chart with CCLI's wording in it that is not SongSelect's is somebody's own arrangement: they said so. As a file it would be
      // taken for SongSelect's again, `originOfChart`)
      source: song.songSelect ? SONGSELECT : hasCcliBumph(chordpro) ? 'manual' : 'file',
      score,
      fromPdf,
    },
    db
  )
  const text = read.chordproText
  const chart = {
    text,
    parsed: parser.parse(text),
    form: await formDocument(text, null),
  }
  // (a chart with nothing in it, which the Worker does not take now, has nothing to name)
  const stanzas = hasSections(text) ? [] : stanzasOf(text)
  const unnamed = stanzas.length ? stanzas : null
  if (!read.sheet)
    return { read, chart, unnamed, unsure, sheet: null, differ: false, differing: [], faults: [] }

  const xml = writeMusicXml(read.sheet)
  const derived = await deriveFromLeadSheet(read.sheet, xml, text)
  const made = sheetText(
    read.title,
    { musicxml: xml, derived, range: readOfMelody(read.sheet) },
    text
  )
  const { sections = [], sheetSections = [] } = derived.detection ?? {}
  const differing = [...sections, ...sheetSections]
    .filter(section => section.differences > 0)
    .map(section => section.label)
  return {
    read,
    chart,
    unnamed,
    unsure,
    sheet: {
      text: made,
      parsed: parser.parse(made),
      form: await formDocument(made, { score: read.sheet, musicxml: xml }),
      score: read.sheet,
      key: derived.sheetKey,
    },
    differ: derived.proposal === 'two-rows',
    differing: [...new Set(differing)],
    faults: likelyFaults(made, text),
  }
}
