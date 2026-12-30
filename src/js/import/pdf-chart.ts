/**
 * What a chart that was read from a PDF says of itself while it waits to be imported (docs/PDF_CHARTS.md): that it was, and which of its lines
 * could be read in more than one way. They are ChordPro's own kind of directive, so that the chart is a ChordPro to everything else, and are
 * taken out before it is saved. Pure: the Worker writes them, and the page reads them.
 */

const FROM_PDF = '{x_chordless_from_pdf: yes}'
/** The same, of a PDF that SongSelect printed: nothing else in the chart says so */
const FROM_SONGSELECT = '{x_chordless_from_pdf: songselect}'
const UNSURE = '{x_chordless_unsure: yes}'

/** The chart, saying that it was read from a PDF, and whether SongSelect printed that, with each line that is one of `unsure` marked */
export function markedFromPdf(
  chordpro: string,
  unsure: string[],
  { songSelect = false } = {}
): string {
  const lines = chordpro.split('\n').map(line => {
    // (a line's words are listed without the chords put in them)
    const isUnsure = unsure.includes(line) || unsure.includes(line.replace(/\[[^\]]*\]/g, ''))
    return isUnsure ? `${UNSURE}\n${line}` : line
  })
  return [songSelect ? FROM_SONGSELECT : FROM_PDF, ...lines].join('\n')
}

/** A waiting chart without those marks, and what they said. A chart that did not come from a PDF is as it was */
export function readMarks(chordpro: string): {
  chordpro: string
  fromPdf: boolean
  songSelect: boolean
  unsure: string[]
} {
  const lines = chordpro.split('\n')
  const [mark] = lines
  if (mark !== FROM_PDF && mark !== FROM_SONGSELECT)
    return { chordpro, fromPdf: false, songSelect: false, unsure: [] }
  return {
    chordpro: lines.filter((line, i) => i && line !== UNSURE).join('\n'),
    fromPdf: true,
    songSelect: mark === FROM_SONGSELECT,
    unsure: lines.filter((_, i) => lines[i - 1] === UNSURE),
  }
}
