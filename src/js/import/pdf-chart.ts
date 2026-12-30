/**
 * What a chart that was read from a PDF says of itself while it waits to be imported (docs/PDF_CHARTS.md): that it was, and which of its lines
 * could be read in more than one way. They are ChordPro's own kind of directive, so that the chart is a ChordPro to everything else, and are
 * taken out before it is saved. Pure: the Worker writes them, and the page reads them.
 */

const FROM_PDF = '{x_chordless_from_pdf: yes}'
const UNSURE = '{x_chordless_unsure: yes}'

/** The chart, saying that it was read from a PDF, with each line that is one of `unsure` marked */
export function markedFromPdf(chordpro: string, unsure: string[]): string {
  const lines = chordpro.split('\n').map(line => {
    // (a line's words are listed without the chords put in them)
    const isUnsure = unsure.includes(line) || unsure.includes(line.replace(/\[[^\]]*\]/g, ''))
    return isUnsure ? `${UNSURE}\n${line}` : line
  })
  return [FROM_PDF, ...lines].join('\n')
}

/** A waiting chart without those marks, and what they said. A chart that did not come from a PDF is as it was */
export function readMarks(chordpro: string): {
  chordpro: string
  fromPdf: boolean
  unsure: string[]
} {
  const lines = chordpro.split('\n')
  if (lines[0] !== FROM_PDF) return { chordpro, fromPdf: false, unsure: [] }
  return {
    chordpro: lines.filter(line => line !== FROM_PDF && line !== UNSURE).join('\n'),
    fromPdf: true,
    unsure: lines.filter((_, i) => lines[i - 1] === UNSURE),
  }
}
