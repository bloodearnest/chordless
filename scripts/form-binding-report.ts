/**
 * How well `form-binding.ts` binds the lead sheets of a library backup to their charts' forms (`docs/RECONCILE.md`, "The
 * experiment", stage 3): the measure that decides the design, the share of songs whose every part binds with no question, and
 * what is left to ask. Then the order each sheet plays, through its bindings, against the guess from the chart (stage 2). Run on
 * the owner's computer: the charts are copyrighted and are never in the repository, so this is not a test and CI does not run it.
 *
 *   node scripts/form-binding-report.ts .backups/server/r2/library [--list]
 *
 * It prints counts, titles and section names only: never words or chords. `--list` prints each question, and where the sheet's
 * order and the guess differ.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { readChart } from '../src/js/chart-read.ts'
import { type Binding, bindSheet, unbound } from '../src/js/form-binding.ts'
import { readMusicXml } from '../src/js/score-musicxml-read.ts'
import { playSteps, sheetSections } from '../src/js/score-structure.ts'
import { chartForm } from '../src/js/song-form.ts'

const folder = process.argv[2]
const list = process.argv.includes('--list')
if (!folder) {
  console.error('usage: node scripts/form-binding-report.ts <folder of song bundles> [--list]')
  process.exit(2)
}

function* bundles(dir: string): Generator<string> {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) yield* bundles(path)
    else if (name.endsWith('.json')) yield path
  }
}

const songs = new Map<string, string>()
for (const path of bundles(folder)) {
  const bundle = JSON.parse(readFileSync(path, 'utf8')) as { chordpro?: string; musicxml?: string }
  if (bundle.chordpro && bundle.musicxml && !songs.has(bundle.chordpro))
    songs.set(bundle.chordpro, bundle.musicxml)
}

const count = <T>(map: Map<T, number>, key: T) => map.set(key, (map.get(key) ?? 0) + 1)

function edits(a: string[], b: string[]): number {
  let row = Array.from({ length: b.length + 1 }, (_, j) => j)
  for (let i = 1; i <= a.length; i++) {
    const next = [i]
    for (let j = 1; j <= b.length; j++)
      next[j] = Math.min(
        (row[j] as number) + 1,
        (next[j - 1] as number) + 1,
        (row[j - 1] as number) + (a[i - 1] === b[j - 1] ? 0 : 1)
      )
    row = next
  }
  return row[b.length] as number
}

let read = 0
let clear = 0
const rows = new Map<string, number>()
const left = new Map<string, number>()
const questions: string[] = []
let ordered = 0
const exact = { byKind: 0, bySection: 0 }
const total = { byKind: 0, bySection: 0 }
const differ: string[] = []

for (const [text, musicxml] of songs) {
  const melody = readMusicXml(musicxml)
  if (!melody) continue
  read++
  const chart = readChart(text)
  const form = chartForm(chart)
  const title = chart.directives.find(each => each.name === 'title')?.value ?? '(no title)'
  const bindings = bindSheet(chart, form, melody)
  for (const binding of bindings)
    count(rows, `${binding.by}, ${binding.sure ? 'sure' : 'a question'}`)
  const boxes = sheetSections(melody)
  const nameOf = (binding: Binding) => {
    const section = form.sections.find(each => each.id === binding.section)
    return section ? (section.variants[binding.variant ?? 0]?.label ?? section.name) : '(none)'
  }
  const asked = bindings.filter(binding => !binding.sure)
  if (!asked.length) clear++
  else
    questions.push(
      `${title}: ${asked
        .map(
          binding =>
            `${boxes[binding.box]?.name || '(no name)'}${binding.row ? ` row ${binding.row + 1}` : ''} → ${nameOf(binding)} (${binding.by} ${binding.score.toFixed(2)})`
        )
        .join('; ')}`
    )
  for (const section of unbound(form, bindings)) if (section.words) count(left, section.kind)

  // The order the sheet plays, through its bindings: a step is its box's row for the pass (or its first, with one row)
  if (asked.length) continue
  const steps = playSteps(melody)
  const sectionOf = (box: number, pass: number) => {
    const mine = bindings.filter(binding => binding.box === box)
    return (mine.find(binding => binding.row === pass - 1) ?? mine[0])?.section ?? null
  }
  const played = steps.map(step => sectionOf(step.section, step.pass))
  const sung = (ids: (string | null)[], by: 'kind' | 'section') => {
    const out = ids.flatMap(id => {
      const section = form.sections.find(each => each.id === id)
      return section?.words ? [by === 'kind' ? section.kind : section.id] : []
    })
    return out.filter((each, i) => each !== out[i - 1])
  }
  ordered++
  const guess = form.guess.map(step => step.section)
  for (const by of ['kind', 'section'] as const) {
    const n = edits(sung(guess, by), sung(played, by))
    const key = by === 'kind' ? 'byKind' : 'bySection'
    if (!n) exact[key]++
    total[key] += n
  }
  const [s, g] = [sung(played, 'section'), sung(guess, 'section')]
  if (edits(g, s)) differ.push(`${title}\n    sheet ${s.join(' ')}\n    guess ${g.join(' ')}`)
}

console.log(`${songs.size} songs with a chart and a lead sheet; ${read} sheets read`)
console.log(`\nEvery part of the sheet bound with no question: ${clear} of ${read}`)
console.log(
  '  Rows of boxes:',
  [...rows]
    .sort()
    .map(([kind, n]) => `${kind} ${n}`)
    .join(', ')
)
console.log(
  '  Sections with words no part of the sheet is sure to be, by kind:',
  [...left].map(([kind, n]) => `${kind} ${n}`).join(', ') || 'none'
)
console.log(
  `\nThe sheet's order, through its bindings, against the guess from the chart (${ordered} songs with no question):`
)
console.log(
  `  The same, by kind: ${exact.byKind}; by section (Verse 1, Verse 2): ${exact.bySection}`
)
console.log(
  `  Changes in all to make the guess the sheet's: by kind ${total.byKind}, by section ${total.bySection}`
)
if (list) {
  console.log('\nQuestions:')
  console.log(questions.join('\n'))
  console.log('\nWhere the sheet and the guess differ (by section):')
  console.log(differ.join('\n'))
}
