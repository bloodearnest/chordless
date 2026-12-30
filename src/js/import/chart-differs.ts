/** What a person is told of how a chart from a PDF differs from the library's, and what that suggests (docs/PDF_CHARTS.md, "How different") */
import type { ChordDifferences } from '../chart/chord-differences.ts'
import { t } from '../text.ts'

/** How many other chords make a chart another arrangement, more likely than not: one is nothing, and two or three may be (the owner, 2026-12-30) */
const ANOTHER = 4

/** The least of a chart's lines a song has the words of, to be the same song: of 454 real PDFs none came near it for another song */
export const SAME_SONG = 0.5

/** Whether a chart is likely to be another arrangement than the library's: only for what is suggested, as a person decides */
export const isAnotherArrangement = ({ count, lines }: ChordDifferences): boolean =>
  count >= ANOTHER || lines.same < lines.all / 2

/** Whether a chart says anything that the library's does not */
export const isDifferent = ({ count, lines }: ChordDifferences): boolean =>
  count > 0 || lines.same < lines.all

/** The chords and the words that are not the library's: the first `most` of the chords by name */
export function sayDifferences({ places, lines }: ChordDifferences, most = 6): string {
  const said = places
    .slice(0, most)
    .map(({ chord, word }) => (word ? t('check-pdf-place', { chord, word }) : chord))
  const more = places.length - said.length
  if (more) said.push(t('check-pdf-more', { n: more }))
  const list = new Intl.ListFormat('en').format(said)
  const other = lines.all - lines.same
  return [
    places.length
      ? t('check-pdf-differences', { n: places.length, list })
      : lines.same
        ? t('check-pdf-same')
        : '',
    other ? t('check-pdf-words', { n: other, total: lines.all }) : '',
  ]
    .filter(Boolean)
    .join(' ')
}
