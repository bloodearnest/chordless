/**
 * How much of a folder of exports the bar grid draws from the lead sheet (`docs/JAZZ_CHARTS.md`): for each song with a ChordPro and a lead
 * sheet, each section of the ChordPro that has chords, whether it is found in the sheet's bars or keeps the line of chords. Run on the owner's
 * computer: the exports are copyrighted and never in the repository, so this is not a test and CI does not run it.
 *
 *   node scripts/bar-grid-report.ts "$(just data-dir)/test-data/export"
 */
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { ChordProParser } from '../src/js/chart/parser.ts'
import { chordKey } from '../src/js/chart/section-bars.ts'
import { readScorePdf } from '../src/js/score/score-pdfjs.ts'
import { barPlacements } from '../src/js/score/score-section.ts'

const folder = process.argv[2]
if (!folder) {
  console.error('usage: node scripts/bar-grid-report.ts <folder of exports>')
  process.exit(2)
}
const files = readdirSync(folder)
let songs = 0
let sections = 0
let drawn = 0
let chartsOwn = 0
let differing = 0
let inferred = 0
const kept: string[] = []
for (const file of files.filter(f => f.endsWith('.cho'))) {
  const id = file.split('-')[0] as string
  const pdf = files.find(f => f.startsWith(`${id}-lead-`) && f.endsWith('.pdf'))
  if (!pdf) continue
  const bytes = readFileSync(join(folder, pdf))
  const score = await readScorePdf(
    bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer
  ).catch(() => null)
  if (!score) continue
  const parsed = new ChordProParser().parse(readFileSync(join(folder, file), 'utf8'))
  const leadKey = (/lead-(.+)\.pdf$/.exec(pdf)?.[1] ?? '')
    .replace(/sharp(m?)$/i, '#$1')
    .replace(/flat(m?)$/i, 'b$1')
  const inSheet = barPlacements({ melody: score, key: leadKey }, parsed)
  songs++
  parsed.sections.forEach((section, i) => {
    const chart = section.lines
      .flatMap(l => l.segments.map(s => s.chord))
      .filter(c => c && chordKey(c))
    if (!chart.length) return
    sections++
    const placement = inSheet?.placements[i]
    if (!placement?.bars.length) {
      kept.push(`${file.replace(/\.cho$/, '')}: ${section.label || '(no label)'}`)
      return
    }
    if (placement.from === 'chart') chartsOwn++
    drawn++
    const bars = placement.bars
    const sheetChords = bars.flatMap(b => b.chords.map(c => c.text))
    if (sheetChords.map(c => chordKey(c)).join() !== chart.map(c => chordKey(c)).join()) differing++
    inferred += bars.reduce((n, b) => n + b.chords.filter(c => c.how === 'inferred').length, 0)
  })
}
console.log(`${songs} songs, ${sections} sections with chords`)
console.log(
  `drawn from the sheet: ${drawn}; of those, the chords differ from the chart's: ${differing}; chords with no place in the sheet: ${inferred}`
)
console.log(`drawn from the chart's own bars (the sheet has no place for them): ${chartsOwn}`)
console.log(`keeping the line of chords: ${kept.length}`)
for (const line of kept) console.log(`  ${line}`)
