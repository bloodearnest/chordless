/**
 * What `song-form.ts` makes of the charts of a library backup (`docs/RECONCILE.md`, "What the readers learnt"), and how its
 * guess at the order a song is sung in compares with the order the song's lead sheet plays, where every step of the sheet is
 * matched to a section of the chart (`matchChart`). Run on the owner's computer: the charts are copyrighted and are never in the
 * repository, so this is not a test and CI does not run it.
 *
 *   node scripts/song-form-report.ts "$(just data-dir)/backups/current" [--list]
 *
 * The folder is the library's current bundles (`node scripts/current-bundles.ts`): the bucket keeps every revision of a
 * bundle, and an old one has an older reading of its lead sheet.
 *
 * It prints counts, titles and the kinds of sections only: never words or chords. `--list` prints, for each song the guess and
 * the sheet differ on, the two orders by kind; and the guess for each song with no lead sheet.
 *
 * The orders are compared by kind (verse, chorus, bridge), not number: the sheet's matching often sends a later verse back to the
 * first, from a sheet that writes one verse of music with the others under it. A kind sung twice in a row is counted once.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { type ReadChart, readChart, toParsedChart } from '../src/js/chart/chart-read.ts'
import { type ChartForm, chartForm, type FormStep } from '../src/js/chart/song-form.ts'
import { readMusicXml } from '../src/js/score/score-musicxml-read.ts'
import { chartTexts } from '../src/js/score/score-section.ts'
import { matchChart, playSteps } from '../src/js/score/score-structure.ts'

const folder = process.argv[2]
const list = process.argv.includes('--list')
if (!folder) {
  console.error('usage: node scripts/song-form-report.ts <folder of song bundles> [--list]')
  process.exit(2)
}

function* bundles(dir: string): Generator<string> {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) yield* bundles(path)
    else if (name.endsWith('.json')) yield path
  }
}

const songs = new Map<string, string | undefined>()
for (const path of bundles(folder)) {
  const bundle = JSON.parse(readFileSync(path, 'utf8')) as { chordpro?: string; musicxml?: string }
  if (bundle.chordpro && !songs.has(bundle.chordpro)) songs.set(bundle.chordpro, bundle.musicxml)
}

const count = <T>(map: Map<T, number>, key: T, n = 1) => map.set(key, (map.get(key) ?? 0) + n)
const sorted = <T>(map: Map<T, number>) => [...map].sort((a, b) => b[1] - a[1])
const titleOf = (chart: ReadChart) =>
  chart.directives.find(each => each.name === 'title')?.value ?? '(no title)'

/** The kinds sung, in order: a section with no words left out, a kind twice in a row once */
function sungKinds(form: ChartForm, steps: FormStep[]): string[] {
  const kinds = steps.flatMap(step => {
    const section = form.sections.find(each => each.id === step.section)
    return section?.words ? [section.kind] : []
  })
  return kinds.filter((kind, i) => kind !== kinds[i - 1])
}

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

let formSections = 0
let added = 0
const relations = new Map<string, number>()
const sizes = new Map<number, number>()
let compared = 0
let withSheet = 0
const exact = { guess: 0, written: 0 }
const total = { guess: 0, written: 0 }
const spread = new Map<string, number>()
const closer = { better: 0, worse: 0 }
const differ: string[] = []
const noSheet: string[] = []

for (const [text, musicxml] of songs) {
  const chart = readChart(text)
  const form = chartForm(chart)
  formSections += form.sections.length
  added += form.guess.filter(step => !step.written).length
  count(sizes, form.sections.length)
  for (const section of form.sections)
    for (const variant of section.variants)
      if (variant.relation !== 'first') count(relations, variant.relation)
  const guess = sungKinds(form, form.guess)
  const melody = musicxml ? readMusicXml(musicxml) : null
  if (!melody) {
    noSheet.push(`${titleOf(chart)}\n    guess ${guess.join(' ')}`)
    continue
  }
  withSheet++
  // (the form's section of each step of the sheet, by the label the step matched; a step not matched, or matched to a `~~`, leaves
  // the song out)
  const idOfLabel = new Map<string, string>()
  for (const section of form.sections)
    for (const variant of section.variants)
      if (!idOfLabel.has(variant.label)) idOfLabel.set(variant.label, section.id)
  const matched = matchChart(melody, playSteps(melody), chartTexts(toParsedChart(chart)))
  const ids = matched.map(each => (each.label === null ? undefined : idOfLabel.get(each.label)))
  if (!ids.length || ids.some(id => id === undefined)) continue
  compared++
  const sheet = sungKinds(
    form,
    ids.map(id => ({ section: id as string, variant: 0, written: false }))
  )
  const written = sungKinds(form, form.written)
  const [g, w] = [edits(guess, sheet), edits(written, sheet)]
  if (!g) exact.guess++
  if (!w) exact.written++
  total.guess += g
  total.written += w
  count(spread, g >= 3 ? '3 or more' : String(g))
  if (g < w) closer.better++
  if (g > w) closer.worse++
  if (g)
    differ.push(`${titleOf(chart)}\n    sheet ${sheet.join(' ')}\n    guess ${guess.join(' ')}`)
}

console.log(
  `${songs.size} distinct charts: ${formSections} sections of a form, ${added} steps added by the guess`
)
console.log(
  '  Sections in a song:',
  sorted(sizes)
    .map(([n, songs]) => `${n}: ${songs}`)
    .join(', ')
)
console.log(
  '  A later variant against its first:',
  sorted(relations)
    .map(([r, n]) => `${r} ${n}`)
    .join(', ')
)
console.log(
  `\nWith a lead sheet: ${withSheet}; every step of the sheet matched to the chart: ${compared}`
)
console.log(
  `  The same order as the sheet (by kind): guess ${exact.guess}, written ${exact.written}`
)
console.log(`  Edits to the sheet's order, in all: guess ${total.guess}, written ${total.written}`)
console.log(
  `  The guess nearer the sheet than the written order: ${closer.better}, further: ${closer.worse}`
)
console.log(
  '  Edits per song for the guess:',
  [...spread]
    .sort()
    .map(([n, songs]) => `${n}: ${songs}`)
    .join(', ')
)
console.log(`\nWith no lead sheet: ${noSheet.length}`)
if (list) {
  console.log('\nWhere the guess and the sheet differ:')
  console.log(differ.join('\n'))
  console.log('\nThe guess for the songs with no lead sheet:')
  console.log(noSheet.join('\n'))
}
