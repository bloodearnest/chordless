import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { test } from 'node:test'

// The app does not read PDFs: the Worker does (`docs/DERIVED_CHARTS.md`, "The import is staged, and it is online only"). `unpdf`
// stays a dependency for the Worker and the email Worker, which read them through these files; nothing else in `src/` may.
const READERS = ['score-pdfjs.ts', 'pdf-text.ts', 'chart-pdf.ts']
const root = resolve(import.meta.dirname, '../src')

const files = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap(entry =>
    entry.isDirectory()
      ? files(join(dir, entry.name))
      : entry.name.endsWith('.ts')
        ? [join(dir, entry.name)]
        : []
  )

test('nothing in the app imports a PDF reader', () => {
  const offenders = files(root).filter(file => {
    if (READERS.some(reader => file.endsWith(`/${reader}`))) return false
    const source = readFileSync(file, 'utf8')
    return /(?:from|import\()\s*['"](?:unpdf|[./]*[\w./-]*(?:score-pdfjs|pdf-text|chart-pdf)(?:\.ts)?)['"]/.test(
      source
    )
  })
  assert.deepEqual(offenders, [])
})
