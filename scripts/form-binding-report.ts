/**
 * How well `form-binding.ts` binds the lead sheets of a library backup to their charts' forms (`docs/RECONCILE.md`, "What the readers learnt"): the measure that decides the design, the share of songs whose every part binds with no question, and
 * what is left to ask. Then the order each sheet plays, through its bindings, against the guess from the chart (stage 2). Run on
 * the owner's computer: the charts are copyrighted and are never in the repository, so this is not a test and CI does not run it.
 *
 *   node scripts/form-binding-report.ts "$(just data-dir)/backups/current" [--list]
 *
 * The folder is the library's current bundles (`node scripts/current-bundles.ts`): the bucket keeps every revision of a
 * bundle, and an old one has an older reading of its lead sheet.
 *
 * It prints counts, titles and section names only: never words or chords. `--list` prints each question, and where the sheet's
 * order and the guess differ.
 *
 * Against the answers the owner checked (`scripts/form-binding-answers.json`), it says of each part: bound sure and right, sure
 * and wrong (the count that must stay 0), or put to a person.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { readChart } from '../src/js/chart/chart-read.ts'
import { type Binding, bindSheet, unbound } from '../src/js/chart/form-binding.ts'
import { chartForm } from '../src/js/chart/song-form.ts'
import { readMusicXml } from '../src/js/score/score-musicxml-read.ts'
import { playSteps, sheetSections } from '../src/js/score/score-structure.ts'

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

interface Answers {
  songs: {
    title: string
    ccli: string
    parts: { box: number; name: string; row: number; section: string }[]
  }[]
}
const answers = (
  JSON.parse(readFileSync(new URL('form-binding-answers.json', import.meta.url), 'utf8')) as Answers
).songs
const marked = { right: 0, wrong: 0, asked: 0, gone: 0 }
const wrongs: string[] = []
const scored = new Set<string>()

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
let bound = 0
const rows = new Map<string, number>()
const lefts = new Map<string, number>()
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
  const answer = answers.find(
    each => each.ccli === chart.directives.find(d => d.name === 'ccli')?.value
  )
  // (a song is scored once: the libraries may hold an earlier revision of its chart too)
  const parts = answer && !scored.has(answer.ccli) ? answer.parts : []
  if (answer) scored.add(answer.ccli)
  // (a part is found by its box's name, which of the boxes of that name it is, and its row: not by the box's place, which a
  // reading that finds a box more, or less, moves)
  const boxNames = sheetSections(melody).map(box => box.name)
  for (const part of parts) {
    const nth = parts.filter(
      each => each.row === 1 && each.name === part.name && each.box < part.box
    ).length
    const box = boxNames.flatMap((name, i) => (name === part.name ? [i] : []))[nth]
    const binding = bindings.find(each => each.box === box && each.row === part.row - 1)
    if (box === undefined || !binding) marked.gone++
    else if (!binding.sure) marked.asked++
    else if (nameOf(binding) === part.section) marked.right++
    else {
      marked.wrong++
      wrongs.push(
        `${title}: ${part.name || '(no name)'}, row ${part.row}: ${nameOf(binding)}, not ${part.section}`
      )
    }
  }
  const asked = bindings.filter(binding => !binding.sure)
  // (no question: every part of the sheet bound sure, and every section of the chart with words bound by one)
  const left = unbound(form, bindings).filter(section => section.words)
  if (!asked.length) bound++
  if (!asked.length && !left.length) clear++
  else
    questions.push(
      `${title}: ${asked
        .map(
          binding =>
            `${boxes[binding.box]?.name || '(no name)'}${binding.row ? ` row ${binding.row + 1}` : ''} → ${nameOf(binding)} (${binding.by} ${binding.score.toFixed(2)})`
        )
        .join('; ')}`
    )
  for (const section of left) count(lefts, section.kind)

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
console.log(`\nEvery part of the sheet bound with no question: ${bound} of ${read}`)
console.log(`  and every section of the chart with words bound too: ${clear} of ${read}`)
console.log(
  '  Rows of boxes:',
  [...rows]
    .sort()
    .map(([kind, n]) => `${kind} ${n}`)
    .join(', ')
)
console.log(
  '  Sections with words no part of the sheet is sure to be, by kind:',
  [...lefts].map(([kind, n]) => `${kind} ${n}`).join(', ') || 'none'
)
console.log(
  `\nAgainst the owner's answers (${answers.length} songs): sure and right ${marked.right}, sure and wrong ${marked.wrong}, asked ${marked.asked}; not on the sheet as read now ${marked.gone}`
)
if (wrongs.length) console.log(wrongs.map(each => `  ${each}`).join('\n'))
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
