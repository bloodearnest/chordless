/**
 * Work out the form of every song of a library that has none, or a stale one, and keep it on the song's row in the Cloudflare D1
 * database (`library_songs.form`: docs/RECONCILE.md, "Storage and sync"). A one-off move from before forms were kept, run by hand;
 * after it, import works a song's form out, and a stale one is worked out again when the song is opened.
 *
 *   node scripts/backfill-song-forms.ts --library <id> [--backup <folder>] [--flows] [--apply]
 *
 * It reads the newest run of a backup (`just backup`): the database's rows, and each song's current bundle from the copy of the
 * bucket. Without `--apply` it changes nothing: it prints the report (the songs bound with no question, the questions song by song,
 * the sections only the sheet has, "one song or two?") and writes the SQL it would run to `.work/backfill-song-forms/backfill-song-forms.sql`.
 * With `--apply` it runs that SQL on the remote database (`wrangler d1 execute --remote`). Each update names the version it was worked
 * out from, so a song changed since the backup is left as it is (run a backup and this again for it); each takes the song's
 * version up, so every device takes the form at its next sync.
 *
 * It prints titles and the names of sections and of the sheet's boxes only: never words or chords.
 */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { type FormDocument, formDocument, isCurrent } from '../src/js/chart/song-form-document.ts'
import { readMusicXml } from '../src/js/score/score-musicxml-read.ts'
import { serverBackup, workDir } from './data-dir.ts'

const args = process.argv.slice(2)
const option = (name: string) => {
  const at = args.indexOf(name)
  return at >= 0 ? args[at + 1] : undefined
}
const library = option('--library')
const backup = option('--backup') ?? serverBackup()
const apply = args.includes('--apply')
if (!library) {
  console.error(
    'usage: node scripts/backfill-song-forms.ts --library <id> [--backup <folder>] [--apply]'
  )
  process.exit(2)
}

const run = readdirSync(backup)
  .filter(name => existsSync(join(backup, name, 'database.sql')))
  .sort()
  .at(-1)
if (!run) {
  console.error(`no backup run with a database.sql in ${backup}: run \`just backup\``)
  process.exit(2)
}

// (the export creates and fills its tables in its own order: keys are not checked)
const db = new DatabaseSync(':memory:', { enableForeignKeyConstraints: false })
db.exec(readFileSync(join(backup, run, 'database.sql'), 'utf8'))
const rows = db
  .prepare(
    'SELECT song_uuid, title, version, bundle_ref, detection, form FROM library_songs WHERE library_id = ? AND deleted_at IS NULL ORDER BY title'
  )
  .all(library) as {
  song_uuid: string
  title: string
  version: number
  bundle_ref: string | null
  detection: string | null
  form: string | null
}[]
if (!rows.length) {
  console.error(`no songs of library ${library} in run ${run}`)
  process.exit(2)
}

const sql = (text: string) => `'${text.replaceAll("'", "''")}'`
const now = new Date().toISOString()
const statements: string[] = []
const counts = {
  songs: rows.length,
  current: 0,
  worked: 0,
  clear: 0,
  questions: 0,
  noSheet: 0,
  split: 0,
  unreadable: 0,
}
const questions: string[] = []
const sheetOnly: string[] = []
const splits: string[] = []
const flows: string[] = []
const defaults = new Map<string, number>()
const doubts = new Map<string, number>()
const doubted: string[] = []

for (const row of rows) {
  const bundle = row.bundle_ref
    ? JSON.parse(readFileSync(join(backup, 'r2', row.bundle_ref), 'utf8'))
    : null
  if (!bundle?.chordpro) {
    counts.unreadable++
    continue
  }
  const previous = row.form ? (JSON.parse(row.form) as FormDocument) : null
  if (await isCurrent(previous, bundle.chordpro, bundle.musicxml ?? null)) {
    counts.current++
    continue
  }
  const score = bundle.musicxml ? readMusicXml(bundle.musicxml) : null
  const form = await formDocument(
    bundle.chordpro,
    score ? { score, musicxml: bundle.musicxml } : null,
    {
      detection: row.detection ? JSON.parse(row.detection) : null,
      previous,
    }
  )
  counts.worked++
  if (!score) counts.noSheet++
  const unsure = form.sections.flatMap(section =>
    section.sheet
      .filter(part => !part.sure)
      .map(
        part =>
          `${part.name || '(no name)'}${part.row ? ` row ${part.row + 1}` : ''} → ${section.name}?`
      )
  )
  const unplaced = form.unplaced.map(
    part => `${part.name || '(no name)'}${part.row ? ` row ${part.row + 1}` : ''} → ?`
  )
  const unbound = score
    ? form.sections
        .filter(
          section => section.chart.length && section.words && !section.sheet.some(part => part.sure)
        )
        .map(section => `${section.name}: nothing on the sheet`)
    : []
  const asked = [...unsure, ...unplaced, ...unbound]
  if (asked.length) {
    counts.questions++
    questions.push(`${row.title}: ${asked.join('; ')}`)
  } else if (score) counts.clear++
  const only = form.sections.filter(section => section.chart.length === 0)
  if (only.length)
    sheetOnly.push(`${row.title}: ${only.map(section => section.name || section.kind).join(', ')}`)
  if (form.split) {
    counts.split++
    splits.push(`${row.title}: ${form.split.why}`)
  }
  // (each step the exact part sung: the chart's label, or the sheet's box and its row of words)
  const short = (id: string) => {
    for (const section of form.sections) {
      const chart = section.chart.find(part => part.id === id)
      if (chart) return chart.label || section.name || '(no label)'
      const sheet = section.sheet.find(part => part.id === id)
      if (sheet)
        return `${sheet.name || section.name || '(no name)'}${sheet.row ? ` row ${sheet.row + 1}` : ''}`
    }
    return '(none)'
  }
  const used = form.structures[form.default.structure] ?? form.structures.chart
  flows.push(`${row.title} (${form.default.structure}): ${used.steps.map(short).join(' · ')}`)
  defaults.set(form.default.structure, (defaults.get(form.default.structure) ?? 0) + 1)
  for (const doubt of form.structures.sheet?.why ?? []) {
    doubts.set(doubt, (doubts.get(doubt) ?? 0) + 1)
    doubted.push(`${row.title}: ${doubt}`)
  }
  statements.push(
    `UPDATE library_songs SET form = ${sql(JSON.stringify(form))}, version = version + 1, modified_at = ${sql(now)} WHERE library_id = ${sql(library)} AND song_uuid = ${sql(row.song_uuid)} AND version = ${row.version};`
  )
}

const list = (title: string, items: string[]) =>
  console.log(`\n${title} (${items.length}):\n${items.map(item => `  ${item}`).join('\n')}`)
console.log(`Library ${library}, backup run ${run}: ${counts.songs} songs`)
console.log(
  `  forms already current: ${counts.current}; to be worked out: ${counts.worked}; with no chart to read: ${counts.unreadable}`
)
console.log(
  `  with a lead sheet, every part bound and every section with words bound: ${counts.clear}`
)
console.log(
  `  with a question: ${counts.questions}; with no lead sheet (the order a guess): ${counts.noSheet}; "one song or two?": ${counts.split}`
)
list('Questions', questions)
list('Sections only the lead sheet has', sheetOnly)
list('"One song or two?"', splits)
const counted = (map: Map<string, number>) =>
  [...map].map(([name, n]) => `${name} ${n}`).join(', ') || 'none'
console.log(`\nThe default structure: ${counted(defaults)}`)
console.log(`The sheet's structure not sure, by why: ${counted(doubts)}`)
if (args.includes('--flows')) {
  list('The sheet structures not sure', doubted)
  list('The default structure of each song', flows)
}

const out = workDir('backfill-song-forms')
mkdirSync(out, { recursive: true, mode: 0o700 })
const file = join(out, 'backfill-song-forms.sql')
writeFileSync(file, `${statements.join('\n')}\n`)
console.log(`\n${statements.length} updates written to ${file}`)
if (!apply) {
  console.log('A dry run: nothing changed. Run again with --apply to write them.')
  process.exit(0)
}
if (!statements.length) process.exit(0)
console.log('Applying to the remote database…')
execFileSync(
  'npx',
  ['wrangler', 'd1', 'execute', 'chordless-teams', '--remote', '--file', file, '--yes'],
  { stdio: 'inherit' }
)
console.log(
  'Applied. Run `just backup` and this again (a dry run) to see which, if any, a change since left out.'
)
