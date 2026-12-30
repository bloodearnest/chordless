/** A song with a lead sheet and the order it is sung in: an intro with only chords, a verse and a chorus */

import { formDocument } from '../src/js/chart/song-form-document.ts'
import type { ChordlessDB } from '../src/js/db.ts'
import type { ScoreMeasure } from '../src/js/score/score.ts'
import { writeMusicXml } from '../src/js/score/score-musicxml.ts'
import { makeSong } from './builders.ts'
import { bar, melodyOf, note } from './score-build.ts'

const CHART = [
  '{title: Echo}',
  '{key: C}',
  '{comment: Intro}',
  '[C] [G]',
  '{comment: Verse 1}',
  '[C]baco bado [G]bafo bago',
  '{comment: Chorus}',
  '[F]caco cado cafo cago',
].join('\n')

/** Two bars with two words each, a chord at the start of each */
const box = (name: string, chords: string[], words: string[]): ScoreMeasure[] =>
  [0, 1].map(k =>
    bar(
      [0, 1].map(i =>
        note('C', 4, { start: i * 2, duration: 2, syllables: [words[k * 2 + i] ?? ''] })
      ),
      { section: k ? null : name, chords: [{ start: 0, text: chords[k] ?? '' }] }
    )
  )
const SHEET = melodyOf(
  'Echo',
  [
    // (a beat to lead in, and the last chord held for a bar)
    bar([note('C', 4, { duration: 1, syllables: ['mm'] })], {
      section: 'INTRO',
      chords: [{ start: 0, text: 'F' }],
      length: 1,
      full: false,
    }),
    ...box('', ['C', 'G'], ['ooh', 'yeah', 'ooh', 'yeah']).map(each => ({
      ...each,
      section: null,
    })),
    bar([note('C', 4, { duration: 4, syllables: ['ooh'] })]),
    ...box('VERSE 1', ['C', 'Am'], ['baco', 'bado', 'bafo', 'bago']),
    ...box('CHORUS', ['F', 'G'], ['caco', 'cado', 'cafo', 'cago']),
  ].map((measure, i) => ({ ...measure, number: i + 1 }))
)

/** The same, up a tone for its chorus */
export const CHANGES_KEY = CHART.replace(
  '{comment: Chorus}\n[F]',
  '{comment: Chorus} {keychange: D}\n[G]'
)

/** Save it to the library as a new song, titled "Echo" */
export async function saveStructuredSong(db: ChordlessDB, chart = CHART) {
  const xml = writeMusicXml(SHEET)
  const form = await formDocument(chart, { score: SHEET, musicxml: xml })
  const uuid = `song-${crypto.randomUUID()}`
  await db.saveChordPro({
    id: `chordpro-${uuid}`,
    content: chart,
    contentHash: uuid,
    lastModified: Date.now(),
  })
  await db.saveSong(
    makeSong({
      uuid,
      id: `title-${uuid}`,
      title: 'Echo',
      titleNormalized: 'echo',
      chordproFileId: `chordpro-${uuid}`,
      key: 'C',
      originalKey: 'C',
      form: { ...form },
    })
  )
  await db.saveScore({
    uuid,
    xml,
    key: 'C',
    createdDate: '2026-12-23T00:00:00Z',
    modifiedDate: '2026-12-23T00:00:00Z',
    contentHash: uuid,
  })
  return { uuid, form }
}
