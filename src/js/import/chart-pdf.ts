/** The chart in a PDF, as ChordPro (docs/PDF_CHARTS.md). For the Worker: the app reads no PDFs (tests/no-pdf-reader-in-app.node.test.ts) */
import { readPages } from '../score/score-pdfjs.ts'
import { type LaidOutChart, readChartLayout } from './chart-layout.ts'

/** Null for a PDF with no chart to read: a scan, a lead sheet, or a file that is damaged */
export async function readChartPdf(pdf: ArrayBuffer): Promise<LaidOutChart | null> {
  try {
    return readChartLayout((await readPages(pdf)).map(({ chars }) => chars))
  } catch (error) {
    console.warn('Could not read the chart of a PDF:', error)
    return null
  }
}
