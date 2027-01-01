/**
 * How well the chart made from a lead sheet reproduces the SongSelect ChordPro of the same song, over a folder of exports
 * (`docs/DERIVED_CHARTS.md`, "The generator"). Run on the owner's computer: the exports are copyrighted and are never in the
 * repository, so this is not a test and CI does not run it.
 *
 *   node scripts/derived-charts-report.ts "$(just data-dir)/test-data/export"
 *
 * The folder holds `<id>-<title>.cho` (a SongSelect ChordPro) and `<id>-lead-<key>.pdf` (its lead sheet): a song with both is
 * measured. It prints the layout scores of the chart made from the lead sheet alone, then with the ChordPro's layout taken
 * (`reconcileChordPro`: what the detector compares), then of the chart the lead sheet's version shows (`sheetChart`), the songs by how many of their lines are reproduced exactly, the worst songs, and what the detector finds.
 */
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { compareCharts } from '../src/js/chart/chart-diff.ts'
import {
  describeScore,
  type LayoutScore,
  layoutScore,
  sumScores,
} from '../src/js/chart/chart-layout-score.ts'
import { deriveSections, toChordPro } from '../src/js/chart/derive-chordpro.ts'
import { reconcileChordPro } from '../src/js/chart/reconcile-chordpro.ts'
import { sheetChart } from '../src/js/chart/sheet-chart.ts'
import { noteToSemitone } from '../src/js/chart/transpose.ts'
import { readScorePdf } from '../src/js/score/score-pdfjs.ts'

const folder = process.argv[2]
if (!folder) {
  console.error('usage: node scripts/derived-charts-report.ts <folder of exports>')
  process.exit(2)
}

const files = readdirSync(folder)
const tonic = (key: string) => {
  const match = /^([A-G][#b]?)/.exec(key.trim())
  return match ? noteToSemitone(match[1] as string) : -1
}

interface Song {
  name: string
  raw: LayoutScore
  reconciled: LayoutScore
  shown: LayoutScore
  detections: string[]
}

const songs: Song[] = []
for (const file of files.filter(f => f.endsWith('.cho'))) {
  const id = file.split('-')[0] as string
  const pdf = files.find(f => f.startsWith(`${id}-lead-`) && f.endsWith('.pdf'))
  if (!pdf) continue
  const bytes = readFileSync(join(folder, pdf))
  const score = await readScorePdf(
    bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer
  ).catch(() => null)
  if (!score) continue
  const chordpro = readFileSync(join(folder, file), 'utf8')
  const made = deriveSections(score)
  const reconciled = toChordPro(reconcileChordPro(made, chordpro))
  // (the lead sheet's key is in its file name: "...-lead-Csharpm.pdf"; the chart names its own)
  const leadKey = (/lead-(.+)\.pdf$/.exec(pdf)?.[1] ?? '')
    .replace(/sharp(m?)$/i, '#$1')
    .replace(/flat(m?)$/i, 'b$1')
  const chartKey = /\{key:\s*([^}]+)\}/.exec(chordpro)?.[1] ?? leadKey
  const shift = tonic(chartKey) >= 0 && tonic(leadKey) >= 0 ? tonic(chartKey) - tonic(leadKey) : 0
  const comparison = compareCharts(chordpro, reconciled, { shift })
  songs.push({
    name: file.replace(/\.cho$/, ''),
    raw: layoutScore(chordpro, toChordPro(made)),
    reconciled: layoutScore(chordpro, reconciled),
    shown: layoutScore(chordpro, sheetChart(score, chordpro, { key: leadKey })),
    detections: [...comparison.chart, ...comparison.sheet].flatMap(s =>
      s.differences.map(d => d.kind)
    ),
  })
}

console.log(`${songs.length} songs with a ChordPro and a lead sheet\n`)
console.log('the lead sheet alone   ', describeScore(sumScores(songs.map(s => s.raw))))
console.log('with the ChordPro      ', describeScore(sumScores(songs.map(s => s.reconciled))))
console.log('the chart it shows     ', describeScore(sumScores(songs.map(s => s.shown))))

const share = (s: Song) => (s.reconciled.lines ? s.reconciled.linesExact / s.reconciled.lines : 1)
const band = (low: number, high: number) =>
  songs.filter(s => share(s) >= low && share(s) < high).length
console.log(
  `\nsongs by the share of their lines reproduced exactly: 98% or more ${band(0.98, 2)} | 95-98% ${band(0.95, 0.98)} | 90-95% ${band(0.9, 0.95)} | 80-90% ${band(0.8, 0.9)} | under 80% ${band(0, 0.8)}`
)
console.log('\nthe weakest:')
for (const song of [...songs].sort((a, b) => share(a) - share(b)).slice(0, 8))
  console.log(`  ${(share(song) * 100).toFixed(0).padStart(3)}%  ${song.name}`)

const found = new Map<string, number>()
for (const song of songs)
  for (const kind of song.detections) found.set(kind, (found.get(kind) ?? 0) + 1)
console.log(
  '\nthe detector, the ChordPro against the chart made from its lead sheet (differences only):'
)
console.log(found.size ? [...found].map(([kind, n]) => `  ${n} ${kind}`).join('\n') : '  none')
console.log(
  `  ${songs.filter(s => !s.detections.length).length} of ${songs.length} songs with none`
)
