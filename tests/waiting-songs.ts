/** Made-up songs waiting to be imported, for the tests of the steps and of saving them all */

import type { WaitingImport } from '../src/js/import/song-imports.ts'
import { writeMusicXml } from '../src/js/score/score-musicxml.ts'
import { measure as m, melodyOf } from './score-build.ts'

export const VERSE = 'Holy is the Lord our God'
export const CHORUS = 'Sing to him for evermore'
const line = (words: string) => words.split(' ')
/** A lead sheet of a verse and a chorus, the verse sung again after it (its second time is a box of its own) */
export const sheetOf = (chorus = CHORUS) => {
  const bars = (from: number, words: string, section: string) => {
    const [a, b, c, d, e, f] = line(words)
    return [
      m(from, [`C4:1:${a}`, `D4:1:${b}`, `E4:2:${c}`], { section, chords: [[0, 'C']] }),
      m(from + 1, [`F4:1:${d}`, `G4:1:${e ?? 'la'}`, `E4:2:${f ?? 'la'}`], { chords: [[0, 'F']] }),
    ]
  }
  return writeMusicXml(
    melodyOf('Holy', [
      ...bars(1, VERSE, 'VERSE 1'),
      ...bars(3, chorus, 'CHORUS'),
      ...bars(5, VERSE, 'VERSE 1'),
    ])
  )
}
export const chartText = (title: string, { chorus = CHORUS, chord = 'C', head = '' } = {}) =>
  `{title: ${title}}\n{key: C}\n${head}\n{comment: Verse 1}\n[${chord}]${VERSE}\n\n{comment: Chorus}\n[C]${chorus}\n`

export const waiting = (
  title: string,
  over: Partial<WaitingImport> = {},
  song = {}
): WaitingImport => ({
  import: {
    id: '01WAITING0000000000000000A',
    version: 2,
    createdAt: '',
    expiresAt: '',
    title,
    ccli: null,
    songSelect: true,
    pickedKey: null,
    lacks: [],
    chart: { key: 'C', name: null },
    sheet: { key: 'C', name: null },
    ...song,
  },
  chordpro: chartText(title),
  musicxml: sheetOf(),
  ...over,
})
/** A song of somebody's own: a ChordPro, and no lead sheet */
export const own = (title: string, chordpro = chartText(title)) =>
  waiting(title, { chordpro, musicxml: null }, { songSelect: false, sheet: null })
