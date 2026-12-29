/** A made-up song made from its lead sheet, whose verses are sung over the same bars: to change its chords (docs/CHART_EDITOR.md) */

import { sheetChart } from '../src/js/chart/sheet-chart.ts'
import type { SongRecord } from '../src/js/data-types.ts'
import type { ChordlessDB } from '../src/js/db.ts'
import { createSong } from '../src/js/library/song-add.ts'
import type { ScoreMeasure } from '../src/js/score/score.ts'
import { writeMusicXml } from '../src/js/score/score-musicxml.ts'
import { scoreRecord } from '../src/js/score/score-record.ts'
import { measure, melodyOf } from './score-build.ts'

/** The bar with a second row of words */
function withRow(made: ScoreMeasure, words: string[]): ScoreMeasure {
  for (const [i, word] of words.entries()) {
    const event = made.voices[0]?.[i]
    if (event?.kind === 'note') event.syllables[1] = word
  }
  return made
}

const SCORE = melodyOf(null, [
  withRow(
    measure(1, ['G4:2:Red', 'A4:2:sky'], {
      section: 'VERSE 1 & 2',
      repeatStart: true,
      barline: 'repeat-end',
      chords: [
        [0, 'G'],
        [1, 'softly'],
        [2, 'C'],
      ],
    }),
    ['Blue', 'sea']
  ),
  measure(2, ['B4:4:night'], { section: 'CHORUS', chords: [[0, 'D']] }),
])

export const RED_SKY = `{title: Red Sky}\n{key: G}\n\n${sheetChart(SCORE, null, { key: 'G' })}`

/** Put it in a library, as an import does */
export async function addRedSky(db: ChordlessDB): Promise<SongRecord> {
  const song = await createSong(RED_SKY, { importSource: 'songselect-lead-sheet' }, db)
  await db.saveScore(scoreRecord(song.uuid, writeMusicXml(SCORE), 'G'))
  return song
}

const STARS_SCORE = melodyOf(null, [
  measure(1, ['r:4'], {
    section: 'INTRO',
    chords: [
      [0, 'G'],
      [2, 'C'],
    ],
  }),
  measure(2, ['B4:4:Stars'], { section: 'CHORUS', chords: [[0, 'D']] }),
  measure(3, ['r:4'], {
    chords: [
      [0, 'G'],
      [1, 'C'],
      [2, 'Em'],
    ],
  }),
])

/** Another, with an intro of chords alone, and a line of them after its words */
export async function addStars(db: ChordlessDB): Promise<SongRecord> {
  const text = `{title: Stars}\n{key: G}\n\n${sheetChart(STARS_SCORE, null, { key: 'G' })}`
  const song = await createSong(text, { importSource: 'songselect-lead-sheet' }, db)
  await db.saveScore(scoreRecord(song.uuid, writeMusicXml(STARS_SCORE), 'G'))
  return song
}

const MORNING_SCORE = melodyOf(null, [
  withRow(
    measure(1, ['G4:1:Morn-', 'A4:1:ing', 'B4:2:comes'], {
      section: 'VERSE 1 & 2',
      repeatStart: true,
      barline: 'repeat-end',
      chords: [[0, 'G']],
    }),
    ['Eve-', 'ning', 'falls']
  ),
])

/** One with words that have no chord, to add some to */
export async function addMorning(db: ChordlessDB): Promise<SongRecord> {
  const text = `{title: Morning}\n{key: G}\n\n${sheetChart(MORNING_SCORE, null, { key: 'G' })}`
  const song = await createSong(text, { importSource: 'songselect-lead-sheet' }, db)
  await db.saveScore(scoreRecord(song.uuid, writeMusicXml(MORNING_SCORE), 'G'))
  return song
}
