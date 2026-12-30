/** What the Worker reads from a song's PDF: its lead sheet or its chart, and its own text */
import { hasCcliBumph } from '../../src/js/chart/ccli-licence.ts'
import { markedFromPdf } from '../../src/js/import/pdf-chart.ts'
import type { Score } from '../../src/js/score/score.ts'

/** A lead sheet is about 125 KB, and the largest of 137 was 211 KB */
export const MAX_PDF_BYTES = 1024 * 1024

/** The lead sheet in a PDF, as the score and as MusicXML, or null when it is not one that can be read */
export async function readLeadSheet(
  pdf: ArrayBuffer
): Promise<{ score: Score; musicxml: string } | null> {
  // (loaded only now: it is large, and most of what the Worker does never reads a PDF)
  const [{ readScorePdf }, { writeMusicXml }] = await Promise.all([
    import('../../src/js/score/score-pdfjs.ts'),
    import('../../src/js/score/score-musicxml.ts'),
  ])
  const score = await readScorePdf(pdf)
  return score ? { score, musicxml: writeMusicXml(score) } : null
}

/** The chart of a PDF as it is kept: its ChordPro, and what it says of itself */
interface KeptChart {
  /** It says that it was read from a PDF (pdf-chart.ts) */
  chordpro: string
  title: string
  key: string | null
  ccli: string | null
  songSelect: boolean
}

/**
 * The chart in a PDF, with its chords over the words, as ChordPro (docs/PDF_CHARTS.md), or null when it has none that can be read. One that
 * prints no title or key is given those of its file's name
 */
export async function readPdfChart(pdf: ArrayBuffer, name: string): Promise<KeptChart | null> {
  const { readChartPdf } = await import('../../src/js/import/chart-pdf.ts')
  const chart = await readChartPdf(pdf.slice(0))
  if (!chart) return null
  const { ccli, songSelect } = chart
  const named = chart.title && chart.key ? chart : await textOfPdf(pdf, name)
  const title = chart.title || named.title.replace(/[{}]/g, '')
  const key = chart.key ?? named.key
  const added = [
    ...(title && !chart.title ? [`{title: ${title}}\n`] : []),
    ...(key && !chart.key ? [`{key: ${key}}\n`] : []),
  ]
  const chordpro = markedFromPdf(`${added.join('')}${chart.chordpro}`, chart.unsure, chart)
  return { chordpro, title, key, ccli, songSelect }
}

/**
 * The chart of a PDF attached to an email, as it is kept until the setlist is made. Null for one with none: a lead sheet, a scan, or a file
 * too large to be a song's
 */
export async function chartToKeep(pdf: ArrayBuffer, name: string): Promise<string | null> {
  if (pdf.byteLength > MAX_PDF_BYTES || (await readLeadSheet(pdf.slice(0)))) return null
  return (await readPdfChart(pdf, name))?.chordpro ?? null
}

/** The PDF's own text, as the import pairs it with a ChordPro: the title, the key and the CCLI number printed on it, and whether it is SongSelect's */
export async function textOfPdf(pdf: ArrayBuffer, name: string) {
  const [{ readPdfText }, { parseChartText }] = await Promise.all([
    import('../../src/js/import/pdf-text.ts'),
    import('../../src/js/import/email-setlist.ts'),
  ])
  const text = await readPdfText(pdf.slice(0))
  const { title, textTitle, key, ccli } = parseChartText(text, name)
  return { title, textTitle: textTitle ?? null, key, ccli, songSelect: hasCcliBumph(text) }
}
