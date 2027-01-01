/**
 * What the charts made from lead sheets have otherwise than SongSelect's ChordPro, over a folder of exports (`docs/DERIVED_CHARTS.md`, "The audit"): run it
 * before and after a change to how a chart is made. Run on the owner's computer: the exports are copyrighted and are never in the
 * repository, so this is not a test and CI does not run it.
 *
 *   node scripts/chart-audit.ts [folder]            what is new since the last `--accept`, and exits with 1 where there is any
 *   node scripts/chart-audit.ts [folder] --all      what is known too
 *   node scripts/chart-audit.ts [folder] --accept   take what there is now as known
 *
 * The folder is `test-data/export/` of the data folder (docs/DATA_FOLDER.md) unless given. It holds `<id>-<title>.cho` and `<id>-lead-<key>.pdf`. What is known is in `scripts/chart-audit-known.json`, as hashes: the words
 * are not in the repository. Known is not checked: it is what was there when it was last accepted.
 */
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { auditChart, type Flag } from '../src/js/chart/chart-audit.ts'
import { deriveFromLeadSheet } from '../src/js/chart/derived-chart.ts'
import { readScorePdf } from '../src/js/score/score-pdfjs.ts'
import { dataPath } from './data-dir.ts'

const KNOWN = join(import.meta.dirname, 'chart-audit-known.json')
/** How many words of a flag are printed */
const SHOWN = 6

const args = process.argv.slice(2)
const folder = args[0]?.startsWith('--')
  ? dataPath('test-data', 'export')
  : (args.shift() ?? dataPath('test-data', 'export'))
const [option] = args
if (option && option !== '--all' && option !== '--accept') {
  console.error('usage: node scripts/chart-audit.ts [folder of exports] [--all | --accept]')
  process.exit(2)
}
const hashOf = ({ section, kind, words }: Flag) =>
  createHash('sha256')
    .update(JSON.stringify([section, kind, words]))
    .digest('hex')
    .slice(0, 12)

// (a line for each song, as the formatter leaves it)
const known: Record<string, string> = JSON.parse(readFileSync(KNOWN, 'utf8'))
const found: Record<string, string> = {}
const files = readdirSync(folder).sort()
const count = { songs: 0, unread: 0, known: 0, new: 0, gone: 0 }
for (const file of files.filter(name => name.endsWith('.cho'))) {
  const id = file.split('-')[0] as string
  const pdf = files.find(name => name.startsWith(`${id}-lead-`) && name.endsWith('.pdf'))
  if (!pdf) continue
  const score = await readScorePdf(new Uint8Array(readFileSync(join(folder, pdf))).buffer).catch(
    () => null
  )
  if (!score) {
    count.unread++
    console.log(`${file}: the lead sheet cannot be read`)
    continue
  }
  count.songs++
  const chordpro = readFileSync(join(folder, file), 'utf8')
  const { generated } = await deriveFromLeadSheet(score, '', chordpro)
  const flags = new Map(auditChart(generated, chordpro).map(flag => [hashOf(flag), flag]))
  const before = new Set(known[id]?.split(' '))
  if (flags.size) found[id] = [...flags.keys()].sort().join(' ')
  count.gone += [...before].filter(hash => !flags.has(hash)).length
  const lines: string[] = []
  for (const [hash, { section, kind, words }] of flags) {
    count[before.has(hash) ? 'known' : 'new']++
    if (before.has(hash) && option !== '--all') continue
    const more = words.length > SHOWN ? ` … (${words.length} words)` : ''
    lines.push(`  ${section}: ${kind} ${words.slice(0, SHOWN).join(' ')}${more}`)
  }
  if (lines.length) console.log([file.replace(/\.cho$/, ''), ...lines].join('\n'))
}
console.log(
  `${count.songs} songs (${count.unread} unread): ${count.new} new, ${count.known} known, ${count.gone} known that are gone`
)
if (option === '--accept') writeFileSync(KNOWN, `${JSON.stringify(found, null, 2)}\n`)
else if (count.new) process.exit(1)
