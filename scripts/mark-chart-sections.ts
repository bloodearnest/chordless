/**
 * Mark the sections of the charts of a library that were saved with none: those whose names were typed as words, or that came from
 * SongSelect with no names (docs/IMPORT_WIZARD.md, "A chart with no sections"). By hand, for songs from before an import saw to it.
 *
 *   node scripts/mark-chart-sections.ts --library <id> [--names <song uuid>=Verse,Chorus,+,Verse]… [--by <account id>] [--backup <folder>] [--apply]
 *
 * It reads the newest run of a backup (`just backup`): the Cloudflare D1 database's rows, and each song's current bundle from the copy of
 * the bucket. A chart is marked by the code an import uses (`mark-sections.ts`), with the lead sheet it is the chart of. One that names no
 * section is listed, with how many parts it has, and is left alone unless `--names` says what each part is (`+` for more of the one before).
 * The order it is sung in, and how it compares with its lead sheet, are worked out again.
 *
 * It writes the SQL and the bundles to `.work/mark-chart-sections/`, and tries the SQL on its own copy of the database. Without `--apply` that is
 * all: with it, the bundles are stored in R2 and then the SQL is run on the Cloudflare D1 database. A row that has changed since the backup is
 * left alone. `--by` is whose change the song's history says it is, and is needed to apply it. The chart as it was stays in the song's history, to go back to.
 *
 * It prints titles and the names of sections only: never words or chords.
 */
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { deriveFromLeadSheet } from '../src/js/chart/derived-chart.ts'
import {
  hasSections,
  markSections,
  nameStanzas,
  namesOf,
  stanzasOf,
  withSections,
} from '../src/js/chart/mark-sections.ts'
import { ChordProParser } from '../src/js/chart/parser.ts'
import { titleOf } from '../src/js/chart/section-label.ts'
import { type FormDocument, formDocument } from '../src/js/chart/song-form-document.ts'
import type { SongRecord } from '../src/js/data-types.ts'
import { chartOf } from '../src/js/library/derived-rows.ts'
import { LEAD_SHEET_SOURCE } from '../src/js/library/song-source.ts'
import { readMusicXml } from '../src/js/score/score-musicxml-read.ts'
import { ulid } from '../src/js/ulid.ts'
import { serverBackup, workDir } from './data-dir.ts'

const args = process.argv.slice(2)
const options = (name: string) =>
  args.flatMap((arg, at) => (arg === name && args[at + 1] ? [args[at + 1] as string] : []))
const [library] = options('--library')
const [by] = options('--by')
const apply = args.includes('--apply')
const backup = options('--backup')[0] ?? serverBackup()
const named = new Map(
  options('--names').map(given => {
    const [uuid = '', names = ''] = given.split('=')
    return [uuid, names.split(',').map(name => name.trim())]
  })
)
if (!library || (apply && !by)) {
  console.error(
    'usage: node scripts/mark-chart-sections.ts --library <id> [--names <song uuid>=Verse,Chorus,+]… [--by <account id>] [--backup <folder>] [--apply]'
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

interface Row {
  song_uuid: string
  song_id: string
  title: string
  version_of: string | null
  version_label: string
  is_default: number
  bundle_ref: string
  version: number
  import_source: string | null
  detection: string | null
  form: string | null
}
interface Bundle {
  chordpro: string
  musicxml: string | null
}

// (the export creates and fills its tables in its own order: keys are not checked)
const db = new DatabaseSync(':memory:', { enableForeignKeyConstraints: false })
db.exec(readFileSync(join(backup, run, 'database.sql'), 'utf8'))
const rows = db
  .prepare(
    'SELECT * FROM library_songs WHERE library_id = ? AND deleted_at IS NULL AND bundle_ref IS NOT NULL ORDER BY title, song_uuid'
  )
  .all(library) as unknown as Row[]
const bundleOf = (row: Row) =>
  JSON.parse(readFileSync(join(backup, 'r2', row.bundle_ref), 'utf8')) as Bundle
/** What `chartOf` reads of a row */
const recordOf = (row: Row) =>
  ({
    uuid: row.song_uuid,
    id: row.song_id,
    variantOf: row.version_of,
    isDefault: row.is_default === 1,
    importSource: row.import_source,
    detection: row.detection ? JSON.parse(row.detection) : null,
  }) as unknown as SongRecord
/** The lead sheet a chart is the chart of, as MusicXML */
function sheetOf(row: Row): string | null {
  const versions = rows.filter(each => each.song_id === row.song_id)
  const records = versions.map(recordOf)
  const sheet = versions.find(
    each =>
      each.import_source === LEAD_SHEET_SOURCE &&
      chartOf(recordOf(each), records)?.uuid === row.song_uuid
  )
  return sheet ? bundleOf(sheet).musicxml : null
}

const sha256 = (text: string) => createHash('sha256').update(text).digest('hex')
const sql = (value: string) => `'${value.replaceAll("'", "''")}'`
const fail = (reason: string): never => {
  console.error(reason)
  process.exit(1)
}
const out = workDir('mark-chart-sections')
rmSync(out, { recursive: true, force: true })
mkdirSync(out, { recursive: true })
const now = new Date().toISOString()
const batch = ulid()
const statements: string[] = []
const stored: string[] = []
const marked: string[] = []
const unnamed: string[] = []

/** The chart with the names given on the command line */
function nameParts(row: Row, chordpro: string, names: string[]): string {
  const parts = stanzasOf(chordpro)
  if (names.length !== parts.length)
    fail(`${row.title} has ${parts.length} parts, and ${names.length} names were given`)
  if (names[0] === '+' || names.some(name => name !== '+' && !titleOf(name)))
    fail(`${row.title}: each name is that of a section, or + for more of the one before`)
  return nameStanzas(
    chordpro,
    namesOf(
      names.map(name => (name === '+' ? null : name)),
      parts
    )
  )
}

for (const row of rows) {
  // (what a lead sheet made has its sections, and is made again from the sheet, never changed)
  if (row.import_source === LEAD_SHEET_SOURCE) continue
  const bundle = bundleOf(row)
  const musicxml = sheetOf(row)
  const score = musicxml === null ? null : readMusicXml(musicxml)
  const names = named.get(row.song_uuid)
  const chordpro = names
    ? nameParts(row, markSections(bundle.chordpro), names)
    : withSections(bundle.chordpro, score)
  named.delete(row.song_uuid)
  const title = `${row.title}${row.version_label ? ` (${row.version_label})` : ''}`
  if (!hasSections(chordpro))
    unnamed.push(`${title}: ${stanzasOf(chordpro).length} parts, ${row.song_uuid}`)
  if (chordpro === bundle.chordpro) continue

  const labels = new ChordProParser().parse(chordpro).sections.map(({ label }) => label ?? '(none)')
  marked.push(`${title}: ${labels.join(' · ')}`)
  const text = JSON.stringify({ ...bundle, chordpro })
  const hash = sha256(text)
  const ref = `library/${library}/songs/${row.song_uuid}/${hash}.json`
  mkdirSync(dirname(join(out, 'r2', ref)), { recursive: true })
  writeFileSync(join(out, 'r2', ref), text)
  stored.push(ref)
  // (only where it was compared before: a chart of somebody's own is not)
  const detection =
    row.detection && score && musicxml
      ? (await deriveFromLeadSheet(score, musicxml, chordpro)).detection
      : null
  const own = bundle.musicxml ? readMusicXml(bundle.musicxml) : null
  const form = await formDocument(
    chordpro,
    own && bundle.musicxml ? { score: own, musicxml: bundle.musicxml } : null,
    { detection, previous: row.form ? (JSON.parse(row.form) as FormDocument) : null }
  )
  const at = `library_id = ${sql(library)} AND song_uuid = ${sql(row.song_uuid)}`
  const values = [
    `content_hash = ${sql(hash)}`,
    `bundle_ref = ${sql(ref)}`,
    `form = ${sql(JSON.stringify(form))}`,
    ...(detection ? [`detection = ${sql(JSON.stringify(detection))}`] : []),
  ]
  statements.push(
    `UPDATE library_songs SET ${values.join(', ')}, version = version + 1, modified_at = ${sql(now)} WHERE ${at} AND version = ${row.version} AND deleted_at IS NULL;`
  )
  const id = ulid()
  statements.push(
    `INSERT INTO activity (activity_id, library_id, kind, actor_account_id, at, song_uuid, version, content_hash, batch_id, summary) SELECT ${sql(id)}, ${sql(library)}, 'edit', ${by ? sql(by) : 'NULL'}, ${sql(now)}, ${sql(row.song_uuid)}, ${row.version + 1}, ${sql(hash)}, ${sql(batch)}, ${sql(JSON.stringify({ fields: ['chart'] }))} WHERE EXISTS (SELECT 1 FROM library_songs WHERE ${at} AND version = ${row.version + 1} AND modified_at = ${sql(now)}) AND NOT EXISTS (SELECT 1 FROM activity WHERE activity_id = ${sql(id)});`
  )
}
if (named.size) fail(`Not a chart of this library: ${[...named.keys()].join(', ')}`)

if (by && !db.prepare('SELECT 1 FROM accounts WHERE account_id = ?').get(by))
  fail(`No such account: ${by}`)

// Try it, on this copy of the database, twice: the second time is to change nothing
const file = join(out, 'sections.sql')
writeFileSync(file, `${statements.join('\n')}\n`)
const everything = () =>
  JSON.stringify(
    ['library_songs', 'activity'].map(table =>
      db.prepare(`SELECT * FROM ${table} ORDER BY 1, 2`).all()
    )
  )
const before = everything()
db.exec(readFileSync(file, 'utf8'))
const once = everything()
db.exec(readFileSync(file, 'utf8'))
if (once !== everything()) fail('Running it a second time changes something. Nothing changed.')
if (statements.length && once === before) fail('It changes nothing on the copy.')

const list = (title: string, items: string[]) =>
  console.log(`\n${title}: ${items.length}${items.map(item => `\n  ${item}`).join('')}`)
console.log(`Library ${library}, backup run ${run}: ${rows.length} rows`)
list('Charts to be marked', marked)
list('Charts that name no section: say what their parts are with --names', unnamed)
console.log(
  `\n${statements.length} statements and ${stored.length} bundles written to ${out}, and tried on the copy`
)
if (!apply) {
  console.log('A dry run: nothing changed. Run again with --apply to write them.')
  process.exit(0)
}
if (!statements.length) process.exit(0)
const wrangler = (...given: string[]) =>
  execFileSync('npx', ['wrangler', ...given], { stdio: ['ignore', 'ignore', 'inherit'] })
// (first: a row never names a bundle that is not there)
for (const ref of stored)
  wrangler(
    'r2',
    'object',
    'put',
    `chordless-songs/${ref}`,
    '--remote',
    '--file',
    join(out, 'r2', ref),
    '--content-type',
    'application/json; charset=utf-8'
  )
wrangler('d1', 'execute', 'chordless-teams', '--remote', '--file', file, '--yes')
console.log(
  'Applied. Run `just backup` and this again (a dry run): it should find nothing to mark.'
)
