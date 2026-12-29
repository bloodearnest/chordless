/**
 * Complete, valid records for tests to start from. Pass only what the test is about:
 * `makeSetlist({ date: '2026-01-04' })`. A test that needs a record the app would never
 * hold (a setlist with no songs list, a chart with no sections) says so with
 * `as unknown as T` where it uses it, so the lie is visible.
 */

import type { FormDocumentSection } from '../src/js/chart/song-form-document.ts'
import type {
  ChartAnnotation,
  ChartSection,
  ParsedChart,
  Setlist,
  SetlistEntry,
  SetlistLocalState,
  SharedChartAnnotation,
  SongInput,
} from '../src/js/data-types.ts'
import type { ImportedSong } from '../src/js/import/email-setlist.ts'
import type { PadSet } from '../src/js/media/pad-set-service.ts'

const NOW = '2026-10-11T10:00:00.000Z'

export const makeEntry = (overrides: Partial<SetlistEntry> = {}): SetlistEntry => ({
  order: 0,
  songId: 'title-song',
  songUuid: 'song-uuid',
  key: null,
  tempo: null,
  notes: '',
  ...overrides,
})

export const makeSetlist = (overrides: Partial<Setlist> = {}): Setlist => ({
  id: 'setlist-1',
  date: '2026-10-11',
  time: '10:30',
  type: 'Church Service',
  name: '',
  songs: [],
  createdDate: NOW,
  modifiedDate: NOW,
  ...overrides,
})

export const makeLocalState = (setlistId: string): SetlistLocalState => ({
  setlistId,
  padsEnabled: true,
  padSound: null,
  clickEnabled: true,
  sectionVisibility: {},
  lastUsedDate: NOW,
})

export const makeSong = (overrides: Partial<SongInput> = {}): SongInput => ({
  uuid: 'song-uuid',
  id: 'title-song',
  variantOf: null,
  isDefault: true,
  variantLabel: '',
  chordproFileId: 'chordpro-song',
  ccliNumber: null,
  title: 'Song',
  titleNormalized: 'song',
  author: null,
  copyright: null,
  key: null,
  originalKey: null,
  tempo: null,
  originalTempo: null,
  time: null,
  importDate: NOW,
  importUser: null,
  importSource: 'test',
  sourceUrl: null,
  modifiedDate: NOW,
  contentHash: '',
  ...overrides,
})

/** (in the personal space the pad tests keep sets in: PERSONAL_PADS in tests/memory-storage.ts) */
export const makePadSet = (overrides: Partial<PadSet> = {}): PadSet => ({
  id: 'drive-pads',
  name: 'Pads',
  spaceId: 'personal-pads',
  spaceName: 'Personal',
  ...overrides,
})

/** A chart of one line per section; each section is the chords of that line's segments */
export const makeChart = (...sections: string[][]): ParsedChart => ({
  metadata: {},
  sections: sections.map(
    (chords): ChartSection => ({
      type: 'section',
      label: null,
      lines: [{ segments: chords.map(chord => ({ chord, lyrics: 'la ' })) }],
    })
  ),
})

/** A song read from an email, with nothing known but its title */
export const makeImportedSong = (
  title: string,
  over: Partial<ImportedSong> = {}
): ImportedSong => ({
  title,
  titles: [title],
  author: null,
  key: null,
  tempo: null,
  time: null,
  ccli: null,
  chartFilename: null,
  listed: null,
  notes: '',
  ...over,
})

/** An annotation saying `text` (its id unless given), on the whole song unless `anchor` puts it somewhere */
export const makeAnnotation = (
  id: string,
  anchor: ChartAnnotation['anchor'] = { kind: 'song' },
  text = id
): SharedChartAnnotation => ({ id, anchor, body: { kind: 'text', text }, modified: NOW })

/**
 * A section of a song's form (`FormDocument`, v3), written once in the chart and boxed once on the lead sheet: its chart's part has the
 * id `id` (at the chart's section `at`), its sheet's part `s` + `id` (named as the sheet names it, "CHORUS")
 */
export const makeFormSection = (id: string, name: string, at: number): FormDocumentSection => ({
  id: `section-${id}`,
  kind: name.toLowerCase().replace(/ \d+$/, ''),
  name,
  words: true,
  chart: [{ id, label: name, at: [at], relation: 'first' }],
  sheet: [
    { id: `s${id}`, box: at, name: name.toUpperCase(), row: 0, part: id, by: 'name', sure: true },
  ],
})
