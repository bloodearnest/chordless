/** What the tests of importing share: songs to import, a stand-in for staging a PDF, and reading a component */
import { ChordlessDB } from '../src/js/db.ts'
import { parseChartText } from '../src/js/import/email-setlist.ts'
import type { StagedPdf } from '../src/js/import/stage-pdf.ts'
import type { Score } from '../src/js/score/score.ts'
import { waitUntil } from './test-helpers.ts'

/** A title no other test uses: the tests share this browser's database */
export const unique = (name: string) => `${name} ${crypto.randomUUID().slice(0, 8)}`

/** A chart in C, with a line of words */
export const chart = (title: string, body = '[C]Hello') => `{title: ${title}}\n{key: C}\n\n${body}`

/**
 * A stand-in for staging a PDF with the Worker (the page's `stage`): what the PDF says of itself is `text(pdf)` (nothing, by default),
 * and its lead sheet is what `read(pdf)` gives (none, by default). Each PDF gets a stage id of its own.
 */
export function staging({
  text = () => '',
  read = async () => null,
}: {
  text?: (pdf: ArrayBuffer) => string
  read?: (pdf: ArrayBuffer) => Promise<Score | null | unknown>
} = {}) {
  let count = 0
  return async (_space: unknown, pdf: ArrayBuffer, name: string): Promise<StagedPdf> => ({
    stageId: `stage-${++count}`,
    score: (await read(pdf)) as Score | null,
    chart: parseChartText(text(pdf), name),
  })
}

/** An element in the page */
export const $ = (element: any, selector: string): any => element.shadowRoot.querySelector(selector)

/** What the page says now, as a person reads it */
export const text = (element: any): string => element.shadowRoot.textContent.replace(/\s+/g, ' ')

/** What the page says once it has drawn what it has */
export async function said(element: any): Promise<string> {
  await element.updateComplete
  return text(element)
}

/** Wait until check() is truthy: the page's database work takes a moment */
export const waitFor = (check: () => unknown, timeout = 2000) =>
  waitUntil(check, 'Timed out waiting', { interval: 10, timeout })

/** Run with saving a lead sheet failing, as a full disk would make it: by itself, or with the version made from it */
export async function whileScoresCannotBeSaved(run: () => Promise<unknown>): Promise<void> {
  const db = ChordlessDB.prototype
  const { saveChanges } = db
  db.saveChanges = async function (changes) {
    if (changes.scores.now.size) throw new Error('disk full')
    return saveChanges.call(this, changes)
  }
  try {
    await run()
  } finally {
    db.saveChanges = saveChanges
  }
}
