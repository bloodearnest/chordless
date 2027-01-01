/**
 * How well `chart-read.ts` reads the charts of a library backup (`docs/RECONCILE.md`, "What the readers learnt"). Run on the
 * owner's computer: the charts are copyrighted and are never in the repository, so this is not a test and CI does not run it.
 *
 *   node scripts/chart-read-report.ts "$(just data-dir)/backups/current"
 *
 * The folder is the library's current bundles (`node scripts/current-bundles.ts`): the bucket keeps every revision of a
 * bundle, and an old one has an older reading of its lead sheet. It reads every song bundle (`<church>/songs/<song>/<hash>.json`) under the folder, folds the copies of a chart the libraries
 * share into one, and prints counts, titles and section labels only: never words or chords.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { type ReadChart, readChart, toParsedChart, writeChart } from '../src/js/chart/chart-read.ts'
import { ChordProParser } from '../src/js/chart/parser.ts'

const folder = process.argv[2]
if (!folder) {
  console.error('usage: node scripts/chart-read-report.ts <folder of song bundles>')
  process.exit(2)
}

function* bundles(dir: string): Generator<string> {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) yield* bundles(path)
    else if (name.endsWith('.json')) yield path
  }
}

const charts = new Map<string, string>()
for (const path of bundles(folder)) {
  const chordpro = (JSON.parse(readFileSync(path, 'utf8')) as { chordpro?: string }).chordpro
  if (chordpro && !charts.has(chordpro)) charts.set(chordpro, path)
}

const title = (chart: ReadChart) =>
  chart.directives.find(each => each.name === 'title')?.value ?? '(no title)'
const count = <T>(map: Map<T, number>, key: T) => map.set(key, (map.get(key) ?? 0) + 1)
const sorted = <T>(map: Map<T, number>) => [...map].sort((a, b) => b[1] - a[1])

let exact = 0
const notExact: string[] = []
const differs: string[] = []
const kinds = new Map<string, number>()
const others = new Map<string, number>()
const shapes = new Map<string, number>()
const marks = new Map<string, number>()
const unknown = new Map<string, number>()
const lines = new Map<string, number>()
const keyChanges: string[] = []
let labels = 0
let typed = 0
let sections = 0

for (const text of charts.keys()) {
  const chart = readChart(text)
  if (writeChart(chart) === text) exact++
  else notExact.push(title(chart))
  if (!isDeepStrictEqual(toParsedChart(chart), new ChordProParser().parse(text)))
    differs.push(title(chart))
  for (const section of chart.sections) {
    sections++
    if (section.key !== (chart.sections[0]?.key ?? null))
      keyChanges.push(`${title(chart)}: ${section.label?.text ?? '-'} in ${section.key}`)
    for (const line of section.lines) {
      count(lines, line.kind)
      for (const piece of line.pieces) {
        if (piece.type !== 'mark') continue
        const name =
          piece.mark.type === 'chord' && piece.mark.optional ? 'chord (optional)' : piece.mark.type
        count(marks, name)
        // (a bracket's text is a chord's name, not words, unless it is long: then only its length)
        if (piece.mark.type === 'unknown')
          count(unknown, piece.raw.length <= 10 ? piece.raw : `(${piece.raw.length} characters)`)
      }
    }
    const label = section.label
    if (!label) continue
    labels++
    if (label.continues || (label.parts.length && label.parts.every(part => part.kind !== 'other')))
      typed++
    for (const part of label.parts) {
      count(kinds, part.kind)
      if (part.kind === 'other') count(others, label.text)
    }
    const shape = [
      label.parts.length > 1 ? `${label.parts.length} parts` : '',
      label.parts.some(part => part.variant) ? 'variant' : '',
      label.note ? 'note' : '',
      label.time ? 'time' : '',
      label.together ? 'together' : '',
      label.continues ? 'continues the section before' : '',
    ].filter(Boolean)
    if (shape.length) count(shapes, shape.join(', '))
  }
}

const list = (items: string[]) => items.map(item => `    ${item}`).join('\n')
const total = [...marks.values()].reduce((sum, n) => sum + n, 0)
console.log(`${charts.size} distinct charts, ${sections} sections`)
console.log(`\nRound trip (written back gives the file exactly): ${exact} of ${charts.size}`)
if (notExact.length) console.log(list(notExact))
console.log(`\nThe same as ChordProParser: ${charts.size - differs.length} of ${charts.size}`)
if (differs.length) console.log(list(differs))
console.log(`\nLabels: ${labels}, every part given a kind: ${typed}`)
console.log(list(sorted(kinds).map(([kind, n]) => `${kind}: ${n}`)))
console.log('  Not given a kind:')
console.log(list(sorted(others).map(([text, n]) => `"${text}": ${n}`)))
console.log('  What labels say besides a name and number:')
console.log(list(sorted(shapes).map(([shape, n]) => `${shape}: ${n}`)))
console.log(`\nBrackets: ${total}, of a known kind: ${total - (marks.get('unknown') ?? 0)}`)
console.log(list(sorted(marks).map(([type, n]) => `${type}: ${n}`)))
console.log('  Not read:')
console.log(list(sorted(unknown).map(([raw, n]) => `[${raw}]: ${n}`)))
console.log(
  `\nLines: ${sorted(lines)
    .map(([kind, n]) => `${kind} ${n}`)
    .join(', ')}`
)
console.log(`\nKey changes (sections in another key than the first): ${keyChanges.length}`)
console.log(list(keyChanges))
