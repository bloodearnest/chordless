/**
 * Move the songs of a library to two versions each: SongSelect's ChordPro, and the one made from its lead sheet (docs/SONG_VERSIONS.md,
 * "How the songs there were got two versions"). A one-off, run by hand; a new import makes the two itself.
 *
 *   node scripts/move-song-versions.ts --library <id> --export <folder> [--backup <folder>] [--names] [--songselect <ccli>,…] [--apply]
 *   node scripts/move-song-versions.ts --library <id> --remake [--read-pdfs] [--backup <folder>] [--apply]
 *
 * It reads the newest run of a backup (`just backup`): the Cloudflare D1 database's rows, and each song's current bundle from the copy of the
 * bucket. The rows are made by the code an import uses (`derived-rows.ts`). It prints what would change, writes the SQL and the
 * bundles it would store to `.work/move-song-versions/`, and tries the SQL on its own copy of the database. Without `--apply` that is all: with it,
 * the bundles are stored in R2 and then the SQL is run on the Cloudflare D1 database, and a row that has changed since the backup is left alone.
 *
 * `--export` is a folder of SongSelect's own ChordPro files (`<ccli>-<title>.cho`): most songs came from before a song said where it was
 * from, so a chart is taken for SongSelect's only where its sections, words and chords are the file's. Any other is listed, and is not moved unless `--songselect` names it.
 *
 * With `--remake` it only makes the lead sheets' versions that are there again, for songs already moved: after a change to how a chart is made
 * from its lead sheet (`GENERATOR_VERSION`). No song is moved, and none has another default. `--export` is not needed.
 * With `--read-pdfs` each lead sheet is first read again from the song's source PDF (its newest, in the backup's copy of the bucket): after a
 * change to how a PDF is read, which a chart made again from the stored MusicXML does not have.
 *
 * It prints titles, the names of sections and counts only: never words or chords.
 */
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { resolveAnchor } from '../src/js/annotations/anchor.ts'
import { type Derived, deriveFromLeadSheet } from '../src/js/chart/derived-chart.ts'
import { ChordProParser } from '../src/js/chart/parser.ts'
import { type FormDocument, formDocument, isCurrent } from '../src/js/chart/song-form-document.ts'
import type {
  AnnotationAnchor,
  ChartSection,
  ChordProRecord,
  ScoreRecord,
  SectionState,
  SongRecord,
} from '../src/js/data-types.ts'
import type { ChordlessDB } from '../src/js/db.ts'
import { readOfMelody } from '../src/js/import/lead-sheet.ts'
import { attachLeadSheet, chartOf } from '../src/js/library/derived-rows.ts'
import { chartFields } from '../src/js/library/song-add.ts'
import { setDefaultVariant } from '../src/js/library/song-change.ts'
import { LEAD_SHEET_SOURCE, SONGSELECT } from '../src/js/library/song-source.ts'
import { UNNAMED } from '../src/js/library/variant-name.ts'
import { writeMusicXml } from '../src/js/score/score-musicxml.ts'
import { readMusicXml } from '../src/js/score/score-musicxml-read.ts'
import { readScorePdf } from '../src/js/score/score-pdfjs.ts'
import { originalSheet } from '../src/js/score/sheet-original.ts'
import { ulid } from '../src/js/ulid.ts'
import { serverBackup, workDir } from './data-dir.ts'

const args = process.argv.slice(2)
const option = (name: string) => {
  const at = args.indexOf(name)
  return at >= 0 ? args[at + 1] : undefined
}
const library = option('--library')
const exported = option('--export')
const remake = args.includes('--remake')
const readPdfs = remake && args.includes('--read-pdfs')
const backup = option('--backup') ?? serverBackup()
if (!library || !(exported || remake)) {
  console.error(
    'usage: node scripts/move-song-versions.ts --library <id> (--export <folder> | --remake [--read-pdfs]) [--backup <folder>] [--names] [--songselect <ccli>,…] [--apply]'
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
  ccli: string | null
  song_key: string | null
  licence: string | null
  is_default: number
  variant_of: string | null
  variant_label: string
  content_hash: string
  bundle_ref: string
  source_history: string
  version: number
  import_source: string | null
  has_score: number | null
  generator: number | null
  detection: string | null
  form: string | null
}
interface Bundle {
  format: 1
  chordpro: string
  musicxml: string | null
  base?: string
  editedFrom?: string
  /** What else it has, which is kept as it is */
  [field: string]: unknown
}

// (the export creates and fills its tables in its own order: keys are not checked)
const db = new DatabaseSync(':memory:', { enableForeignKeyConstraints: false })
db.exec(readFileSync(join(backup, run, 'database.sql'), 'utf8'))
const rows = db
  .prepare(
    'SELECT * FROM library_songs WHERE library_id = ? AND deleted_at IS NULL ORDER BY title, song_uuid'
  )
  .all(library) as unknown as Row[]
const bundles = new Map(
  rows.map(row => [
    row.song_uuid,
    JSON.parse(readFileSync(join(backup, 'r2', row.bundle_ref), 'utf8')) as Bundle,
  ])
)
const bundleOf = (row: Row) => bundles.get(row.song_uuid) as Bundle

const parse = (chordpro: string) => new ChordProParser().parse(chordpro)
const scoreOf = (musicxml: string) => {
  const score = readMusicXml(musicxml)
  if (!score) throw new Error('a stored lead sheet that cannot be read')
  return score
}
/** The CCLI number a lead sheet says it is of */
const numberIn = (notice: string[]) =>
  notice.map(line => /^CCLI Song #\s*(\d+)/i.exec(line)?.[1]).find(Boolean)
/**
 * A lead sheet as its newest source PDF reads today, as MusicXML: null where it has none, or it cannot be read. A song's variants can be
 * other arrangements, each with a PDF and a CCLI number of its own, and all in the song's folder: so it is the newest with this sheet's number.
 * One that was a song of its own, and was merged into this one, has its PDF in the folder it had then
 */
async function readAgain(row: Row, stored: string): Promise<string | null> {
  const number = numberIn(scoreOf(stored).notice)
  for (const song of new Set([row.song_id, `ccli-${number}`])) {
    const folder = join(backup, 'r2', 'library', library as string, 'song-pdfs', song)
    if (!existsSync(folder)) continue
    // (the newest sorts first: `library-pdf.ts`)
    for (const file of readdirSync(folder).sort()) {
      const score = await readScorePdf(new Uint8Array(readFileSync(join(folder, file))).buffer)
      if (score && numberIn(score.notice) === number) return writeMusicXml(score)
    }
  }
  return null
}
const sha256 = (text: string) => createHash('sha256').update(text).digest('hex')
const sql = (value: string | number | null) =>
  value === null
    ? 'NULL'
    : typeof value === 'number'
      ? String(value)
      : `'${value.replaceAll("'", "''")}'`

/** The sections, words and chords of a chart, as text to compare: not the directives at its head */
const music = (chordpro: string) =>
  JSON.stringify(
    parse(chordpro).sections.map(section => [
      section.label,
      section.lines.map(line => line.segments.map(({ chord, lyrics }) => [chord, lyrics])),
    ])
  )
const files = new Map(
  (exported ? readdirSync(exported) : [])
    .filter(name => name.endsWith('.cho'))
    .map(name => [name.split('-')[0], name])
)
/** The songs whose charts the owner says are SongSelect's, by CCLI number: for one that has no file to compare with */
const known = option('--songselect')?.split(',') ?? []
/** Whether a chart is SongSelect's own, as its file has it */
function isSongSelects(row: Row): boolean {
  const { chordpro, base } = bundleOf(row)
  if (base !== undefined) return false
  if (row.import_source === SONGSELECT || known.includes(row.ccli ?? '')) return true
  const file = row.ccli && files.get(row.ccli)
  return Boolean(
    file && music(readFileSync(join(exported as string, file), 'utf8')) === music(chordpro)
  )
}

/** A row as a device has it once it is downloaded (`library-song-sync.ts`): what `derived-rows.ts` reads and copies */
function recordOf(row: Row, importSource: string | null): SongRecord {
  const { chordpro } = bundleOf(row)
  const fields = chartFields(parse(chordpro).metadata)
  return {
    uuid: row.song_uuid,
    id: row.song_id,
    variantOf: row.variant_of,
    isDefault: row.is_default === 1,
    variantLabel: row.variant_label,
    chordproFileId: `file-${row.song_uuid}`,
    ccliNumber: row.ccli,
    title: row.title,
    key: row.song_key ?? fields.key ?? null,
    originalKey: fields.originalKey ?? fields.key ?? null,
    importSource,
    licence: row.licence,
    generator: row.generator,
    detection: row.detection ? JSON.parse(row.detection) : null,
    form: row.form ? JSON.parse(row.form) : null,
  } as unknown as SongRecord
}

/** The rows of one song in memory, as `derived-rows.ts` uses the local IndexedDB database */
function memory(records: SongRecord[], scores: Map<string, string>) {
  const songs = new Map(records.map(record => [record.uuid, record]))
  const kept = new Map([...scores].map(([uuid, xml]) => [uuid, { uuid, xml } as ScoreRecord]))
  const charts = new Map(
    records.map(({ uuid, chordproFileId }) => {
      const { chordpro, base, editedFrom } = bundles.get(uuid) as Bundle
      return [
        chordproFileId,
        { id: chordproFileId, content: chordpro, base, editedFrom } as ChordProRecord,
      ]
    })
  )
  const device = {
    getSong: async (uuid: string) => songs.get(uuid),
    getSongVariants: async () => [...songs.values()],
    getScore: async (uuid: string) => kept.get(uuid),
    deleteScore: async (uuid: string) => kept.delete(uuid),
    getChordPro: async (id: string) => charts.get(id),
    // (what a setlist shows is not changed: no entry is written)
    getAllSetlists: async () => [],
    saveSong: async (song: SongRecord) => songs.set(song.uuid, song),
    updateSong: async (uuid: string, change: (song: SongRecord) => unknown) => {
      const draft = { ...(songs.get(uuid) as SongRecord) }
      change(draft)
      songs.set(uuid, draft)
      return draft
    },
    saveLibraryBundle: async (
      song: SongRecord,
      chart: ChordProRecord,
      score: ScoreRecord | null
    ) => {
      songs.set(song.uuid, song)
      charts.set(chart.id, chart)
      if (score) kept.set(song.uuid, score)
    },
  } as unknown as ChordlessDB
  return {
    device,
    songs,
    bundle(song: SongRecord): Bundle {
      const { content, base, editedFrom } = charts.get(song.chordproFileId) as ChordProRecord
      const {
        format,
        chordpro,
        musicxml,
        base: _b,
        editedFrom: _e,
        ...others
      } = bundles.get(song.uuid) ?? { format: 1, chordpro: '', musicxml: null }
      return {
        format: 1,
        chordpro: content,
        musicxml: kept.get(song.uuid)?.xml ?? null,
        ...(base !== undefined && editedFrom !== undefined ? { base, editedFrom } : {}),
        ...others,
      }
    },
  }
}

const out = workDir('move-song-versions')
rmSync(out, { recursive: true, force: true })
mkdirSync(out, { recursive: true })
const now = new Date().toISOString()
const batch = ulid()
const statements: string[] = []
const stored = new Set<string>()

/** Keep a bundle to be stored, under its own hash as the Worker does */
function store(uuid: string, bundle: Bundle) {
  const text = JSON.stringify(bundle)
  const hash = sha256(text)
  const ref = `library/${library}/songs/${uuid}/${hash}.json`
  mkdirSync(dirname(join(out, 'r2', ref)), { recursive: true })
  writeFileSync(join(out, 'r2', ref), text)
  stored.add(ref)
  return { hash, ref }
}

/** Who added a song and when, as the library says it of the row that is there (`listSongCreators`) */
function creatorOf(uuid: string): { by: string | null; at: string | null } {
  const first = db
    .prepare(
      'SELECT kind, actor_account_id, at, version, summary FROM activity WHERE library_id = ? AND song_uuid = ? ORDER BY activity_id LIMIT 1'
    )
    .get(library as string, uuid) as
    | {
        kind: string
        actor_account_id: string | null
        at: string
        version: number
        summary: string
      }
    | undefined
  if (!first) return { by: null, at: null }
  const at = first.kind === 'baseline' ? JSON.parse(first.summary).addedAt : first.at
  return { by: first.actor_account_id, at: at ?? null }
}

/** An entry of the history, once, for a version of a song that this has written */
function entry(
  kind: string,
  song: { uuid: string; version: number; hash: string },
  by: string | null,
  summary: object
) {
  const id = ulid()
  const values = [
    id,
    library as string,
    kind,
    by,
    now,
    song.uuid,
    song.version,
    song.hash,
    batch,
    JSON.stringify(summary),
  ]
  statements.push(
    `INSERT INTO activity (activity_id, library_id, kind, actor_account_id, at, song_uuid, version, content_hash, batch_id, summary) SELECT ${values.map(sql).join(', ')} WHERE EXISTS (SELECT 1 FROM library_songs WHERE library_id = ${sql(library as string)} AND song_uuid = ${sql(song.uuid)} AND version = ${song.version} AND modified_at = ${sql(now)}) AND NOT EXISTS (SELECT 1 FROM activity WHERE activity_id = ${sql(id)});`
  )
}

/** Change a row to what it now is: only where it is still at the version the backup has */
function change(row: Row, song: SongRecord, bundle: Bundle, form: FormDocument) {
  const { hash, ref } =
    JSON.stringify(bundle) === JSON.stringify(bundleOf(row))
      ? { hash: row.content_hash, ref: row.bundle_ref }
      : store(row.song_uuid, bundle)
  const generator = song.generator ?? null
  const values = {
    song_key: song.key,
    is_default: Number(song.isDefault),
    variant_of: song.variantOf,
    variant_label: song.variantLabel,
    import_source: song.importSource || null,
    has_score: Number(bundle.musicxml !== null),
    generator,
    detection: song.detection ? JSON.stringify(song.detection) : null,
    content_hash: hash,
    bundle_ref: ref,
    form: JSON.stringify(form),
  }
  const at = `library_id = ${sql(library as string)} AND song_uuid = ${sql(row.song_uuid)}`
  const changed = Object.entries(values).filter(([name, value]) => row[name as keyof Row] !== value)
  if (!changed.length) return
  statements.push(
    `UPDATE library_songs SET ${changed.map(([name, value]) => `${name} = ${sql(value)}`).join(', ')}, version = version + 1, modified_at = ${sql(now)} WHERE ${at} AND version = ${row.version} AND deleted_at IS NULL;`
  )
  // (a form alone is not a change anyone made, and has never had an entry)
  if (hash === row.content_hash) return
  entry(
    'regenerate',
    { uuid: row.song_uuid, version: row.version + 1, hash },
    creatorOf(row.song_uuid).by,
    { fields: ['chart', 'variant'] }
  )
}

/** A new row, for the chart of `row`: only where that row is still at the version the backup has. It goes before the change of it */
function add(row: Row, song: SongRecord, bundle: Bundle, form: FormDocument) {
  const { hash, ref } = store(song.uuid, bundle)
  const values: Record<string, string | number | null> = {
    library_id: library as string,
    song_uuid: song.uuid,
    song_id: song.id,
    title: song.title,
    ccli: song.ccliNumber,
    song_key: song.key,
    licence: song.licence ?? null,
    is_default: Number(song.isDefault),
    variant_of: song.variantOf,
    variant_label: song.variantLabel,
    content_hash: hash,
    bundle_ref: ref,
    source_history: row.source_history,
    version: 1,
    modified_at: now,
    import_source: song.importSource || null,
    has_score: Number(bundle.musicxml !== null),
    generator: song.generator ?? null,
    detection: song.detection ? JSON.stringify(song.detection) : null,
    form: JSON.stringify(form),
  }
  statements.push(
    `INSERT INTO library_songs (${Object.keys(values).join(', ')}) SELECT ${Object.values(values).map(sql).join(', ')} WHERE EXISTS (SELECT 1 FROM library_songs WHERE library_id = ${sql(library as string)} AND song_uuid = ${sql(row.song_uuid)} AND version = ${row.version} AND deleted_at IS NULL);`
  )
  // (it is the chart the song has had, so who added it and when are the song's: a baseline says so, docs/LIBRARY_HISTORY.md)
  const { by, at } = creatorOf(row.song_uuid)
  entry('baseline', { uuid: song.uuid, version: 1, hash }, by, at ? { addedAt: at } : {})
}

interface Moved {
  title: string
  was: { sections: ChartSection[]; form: FormDocument }
  now: { sections: ChartSection[]; form: FormDocument }
}
/** The songs whose row has another text, by the row's uuid: what is kept for them is to be found again */
const moved = new Map<string, Moved>()
const report = {
  readAgain: [] as string[],
  noPdf: [] as string[],
  moved: [] as string[],
  differ: [] as string[],
  notSongSelects: [] as string[],
  remade: [] as string[],
  defaults: [] as string[],
  noChart: [] as string[],
  untouched: 0,
  forms: 0,
}
const differencesOf = (derived: Derived) =>
  [
    ...(derived.detection?.key === false ? ['another key'] : []),
    ...[...(derived.detection?.sections ?? []), ...(derived.detection?.sheetSections ?? [])]
      .filter(section => section.differences > 0)
      .map(section => `${section.label ?? '(no name)'} ${section.differences}`),
  ].join(', ')

const songIds = [...new Set(rows.map(row => row.song_id))]
for (const songId of songIds) {
  const versions = rows.filter(row => row.song_id === songId)
  /** The rows the move writes, which have their forms with it */
  const written = new Set<string>()
  // (a song has a lead sheet for each arrangement of it, and each has its own chart)
  const sheets = versions.filter(row => row.import_source === LEAD_SHEET_SOURCE)
  for (const sheetRow of sheets.length ? sheets : [undefined]) {
    const scored = sheetRow ?? versions.find(row => bundleOf(row).musicxml !== null)
    // (either may be the variant of the other: by the app's own rule)
    const chart =
      sheetRow &&
      chartOf(
        recordOf(sheetRow, sheetRow.import_source),
        versions.map(row => recordOf(row, row.import_source))
      )
    const chartRow = sheetRow ? versions.find(row => row.song_uuid === chart?.uuid) : scored
    if (sheetRow && !chartRow) report.noChart.push(sheetRow.title)
    if (scored && chartRow && (sheetRow || !remake)) {
      const before = bundleOf(scored).musicxml as string
      const again = readPdfs ? await readAgain(scored, before) : null
      if (again && again !== before) report.readAgain.push(chartRow.title)
      if (readPdfs && !again) report.noPdf.push(chartRow.title)
      // (what a person put right in it is put right again: `remakeSheetRow`)
      const musicxml = again ?? originalSheet(before)
      const isFixed = originalSheet(before) !== before
      const score = scoreOf(musicxml)
      const chartText = bundleOf(chartRow).chordpro
      const derived = await deriveFromLeadSheet(score, musicxml, chartText)
      const official = isSongSelects(chartRow)
      if (!official && !sheetRow)
        report.notSongSelects.push(
          `${chartRow.title}: ${derived.proposal === 'two-rows' ? `they differ (${differencesOf(derived)})` : 'they agree'}`
        )
      else if (derived.proposal === 'two-rows' && !sheetRow)
        report.differ.push(`${chartRow.title}: ${differencesOf(derived)}`)
      else {
        const songs = versions.map(row =>
          recordOf(row, row === chartRow && official ? SONGSELECT : row.import_source)
        )
        // (a song with one row is as one whose lead sheet has just come: its row has the chart alone)
        const local = memory(
          songs,
          new Map(sheetRow ? [[sheetRow.song_uuid, isFixed ? before : musicxml]] : [])
        )
        const melody = readOfMelody(score)
        await attachLeadSheet(local.device, local.songs.get(chartRow.song_uuid) as SongRecord, {
          musicxml,
          derived,
          range: melody && { low: melody.low, high: melody.high },
        })
        // (as a new import's is: the owner, 2026-12-23. A setlist that plays the chart goes on playing it)
        if (sheetRow && chartRow.is_default === 1 && !remake) {
          await setDefaultVariant(sheetRow.song_uuid, local.device)
          report.defaults.push(sheetRow.title)
        }
        for (const [uuid, song] of [...local.songs].reverse()) {
          const row = versions.find(each => each.song_uuid === uuid)
          // (the song's other versions, a person's own: not of the pair)
          if (row && row !== chartRow && row !== sheetRow) continue
          // (made before the name was settled, and nobody has given it another)
          if (row === sheetRow && song.variantLabel === 'SongSelect Lead Sheet')
            song.variantLabel = UNNAMED
          const bundle = local.bundle(song)
          const kept = row?.form ? (JSON.parse(row.form) as FormDocument) : null
          const form =
            (await isCurrent(kept, bundle.chordpro, bundle.musicxml)) && kept
              ? kept
              : await formDocument(
                  bundle.chordpro,
                  bundle.musicxml
                    ? { score: scoreOf(bundle.musicxml), musicxml: bundle.musicxml }
                    : null,
                  { detection: song.detection as never, previous: kept }
                )
          if (!row) add(chartRow, song, bundle, form)
          else {
            written.add(uuid)
            change(row, song, bundle, form)
            if (bundle.chordpro !== bundleOf(row).chordpro)
              moved.set(uuid, {
                title: row.title,
                was: {
                  sections: parse(bundleOf(row).chordpro).sections,
                  form: await formDocument(
                    bundleOf(row).chordpro,
                    { score: scoreOf(before), musicxml: before },
                    {
                      detection: derived.detection as never,
                    }
                  ),
                },
                now: { sections: parse(bundle.chordpro).sections, form },
              })
          }
        }
        if (sheetRow)
          report.remade.push(
            `${sheetRow.title}: ${derived.proposal === 'two-rows' ? `they differ (${differencesOf(derived)})` : 'they agree'}`
          )
        else report.moved.push(chartRow.title)
      }
    }
  }
  for (const row of versions) {
    if (written.has(row.song_uuid)) continue
    const { chordpro, musicxml } = bundleOf(row)
    const previous = row.form ? (JSON.parse(row.form) as FormDocument) : null
    if (await isCurrent(previous, chordpro, musicxml)) {
      report.untouched++
      continue
    }
    const form = await formDocument(
      chordpro,
      musicxml ? { score: scoreOf(musicxml), musicxml } : null,
      { detection: row.detection ? JSON.parse(row.detection) : null, previous }
    )
    report.forms++
    statements.push(
      `UPDATE library_songs SET form = ${sql(JSON.stringify(form))}, version = version + 1, modified_at = ${sql(now)} WHERE library_id = ${sql(library)} AND song_uuid = ${sql(row.song_uuid)} AND version = ${row.version} AND deleted_at IS NULL;`
    )
  }
}

// What people keep for the songs: annotations are found again by the app where they are shown, so are only counted here; hidden and folded
// sections are kept by number, so are moved by the form

const teamSetlists = db
  .prepare(
    `SELECT s.setlist_id, s.name, s.date, s.songs FROM setlists s JOIN teams t ON t.space_id = s.space_id
     JOIN libraries l ON l.church_id = t.church_id WHERE l.library_id = ?`
  )
  .all(library) as { setlist_id: string; name: string; date: string; songs: string }[]
const inChurch = new Set(teamSetlists.map(({ setlist_id }) => setlist_id))

const annotations = { found: 0, already: 0, lost: [] as string[] }
/** Whether an annotation that has its place on the old text has one on the new */
function count(uuid: string, all: { anchor: AnnotationAnchor }[] | undefined, whose: string) {
  const song = moved.get(uuid)
  if (!song) return
  for (const { anchor } of all ?? []) {
    if (!resolveAnchor(song.was.sections, anchor).sure) annotations.already++
    else if (resolveAnchor(song.now.sections, anchor).sure) annotations.found++
    else annotations.lost.push(`${song.title} (${whose})`)
  }
}
for (const setlist of teamSetlists)
  for (const entry of JSON.parse(setlist.songs)) count(entry.songUuid, entry.annotations, 'shared')

/** The number a section is kept under (`section-place.ts`), and the section kept under a number */
const numberOf = (sections: ChartSection[], index: number) => sections[index]?.place ?? index
const keptAs = (sections: ChartSection[], place: number) =>
  sections.find((_, index) => numberOf(sections, index) === place)

/**
 * Where each section of the old text is in the new, by the numbers they are kept under: by the rows of the lead sheet both are bound to. A section of the new text that is of
 * two of the old is of both
 */
function sectionsMoved({ was, now: made }: Moved): Map<number, number[]> {
  const places = ({ sections, form }: Moved['was']) => {
    const found = new Map<string, number[]>()
    for (const section of form.sections)
      for (const { box, row, part, sure } of section.sheet) {
        const at = section.chart.find(each => each.id === part)?.at
        if (sure && at)
          found.set(`${box}:${row}`, [
            ...(found.get(`${box}:${row}`) ?? []),
            ...at.map(index => numberOf(sections, index)),
          ])
      }
    return found
  }
  const before = places(was)
  const from = new Map<number, number[]>()
  for (const [key, at] of places(made))
    for (const section of at)
      from.set(section, [...new Set([...(from.get(section) ?? []), ...(before.get(key) ?? [])])])
  return from
}

const isSet = (state: SectionState | undefined) =>
  Boolean(
    state && (state.isHidden || state.isCollapsed || (state.hideMode && state.hideMode !== 'none'))
  )
const sections = { kept: 0, cleared: [] as string[], moved: [] as string[], people: 0 }
interface Kept {
  sections?: Record<string, Record<number, SectionState>>
  annotations?: Record<string, { anchor: AnnotationAnchor }[]>
}
for (const overlay of db
  .prepare('SELECT account_id, body, version FROM account_overlays')
  .all() as {
  account_id: string
  body: string
  version: number
}[]) {
  const body = JSON.parse(overlay.body) as { setlists?: Record<string, { state?: Kept }> }
  let changed = false
  for (const [setlistId, { state }] of Object.entries(body.setlists ?? {})) {
    if (!state || !inChurch.has(setlistId)) continue
    for (const [uuid, all] of Object.entries(state.annotations ?? {})) count(uuid, all, 'private')
    for (const [uuid, states] of Object.entries(state.sections ?? {})) {
      const song = moved.get(uuid)
      if (!song) continue
      const from = sectionsMoved(song)
      const next: Record<number, SectionState> = {}
      const used = new Set<number>()
      for (const [to, sources] of [...from].sort(([a], [b]) => a - b)) {
        const given = sources.map(source => states[source])
        const [first] = given
        // (two sections of the old text that are one of the new, and are not shown alike: it is shown as usual)
        if (!first || given.some(each => JSON.stringify(each) !== JSON.stringify(first))) continue
        next[to] = first
        for (const source of sources) used.add(source)
        if (isSet(first))
          sections.moved.push(
            `${song.title}: ${sources.map(source => keptAs(song.was.sections, source)?.label).join(' + ')} → ${keptAs(song.now.sections, to)?.label}`
          )
      }
      for (const [at, each] of Object.entries(states))
        if (isSet(each)) {
          if (used.has(Number(at))) sections.kept++
          else
            sections.cleared.push(
              `${song.title}: ${keptAs(song.was.sections, Number(at))?.label ?? '(no such section)'}`
            )
        }
      if (JSON.stringify(next) === JSON.stringify(states)) continue
      ;(state.sections as Record<string, unknown>)[uuid] = next
      changed = true
    }
  }
  if (!changed) continue
  sections.people++
  statements.push(
    `UPDATE account_overlays SET body = ${sql(JSON.stringify(body))}, version = version + 1, modified_at = ${sql(now)} WHERE account_id = ${sql(overlay.account_id)} AND version = ${overlay.version};`
  )
}

// Try it, on this copy of the database, twice: the second time is to change nothing

const file = join(out, 'move.sql')
writeFileSync(file, `${statements.join('\n')}\n`)
const everything = () =>
  sha256(
    JSON.stringify(
      ['library_songs', 'activity', 'account_overlays', 'setlists'].map(table =>
        db.prepare(`SELECT * FROM ${table} ORDER BY 1, 2`).all()
      )
    )
  )
const problems: string[] = []
db.exec(readFileSync(file, 'utf8'))
const once = everything()
db.exec(readFileSync(file, 'utf8'))
if (once !== everything()) problems.push('running it a second time changes something')
const after = db
  .prepare('SELECT * FROM library_songs WHERE library_id = ? AND deleted_at IS NULL')
  .all(library) as unknown as Row[]
const everyRow = new Set(
  db
    .prepare('SELECT song_uuid FROM library_songs WHERE library_id = ?')
    .all(library)
    .map(row => row.song_uuid)
)
for (const songId of songIds) {
  const versions = after.filter(row => row.song_id === songId)
  const title = versions[0]?.title
  if (versions.filter(row => row.is_default === 1).length !== 1)
    problems.push(`${title}: not one default`)
  // (what it is a variant of can have been deleted since: it is there still, to be restored)
  for (const row of versions)
    if (row.variant_of && !everyRow.has(row.variant_of))
      problems.push(`${title}: a version of a song that is not there`)
}
for (const row of after) {
  const text = readFileSync(
    join(stored.has(row.bundle_ref) ? join(out, 'r2') : join(backup, 'r2'), row.bundle_ref),
    'utf8'
  )
  const bundle = JSON.parse(text) as Bundle
  if (sha256(text) !== row.content_hash) problems.push(`${row.title}: not the bundle it names`)
  // (none: a row from before it was recorded)
  if (row.has_score !== null && Number(bundle.musicxml !== null) !== row.has_score)
    problems.push(`${row.title}: has_score`)
  if (
    row.form &&
    !(await isCurrent(JSON.parse(row.form) as FormDocument, bundle.chordpro, bundle.musicxml))
  )
    problems.push(`${row.title}: its form is stale`)
}
const hashes = after.map(row => row.content_hash)
if (new Set(hashes).size !== hashes.length) problems.push('two versions have the same content')

const list = (title: string, items: string[], names = true) =>
  console.log(
    `\n${title}: ${items.length}${names && items.length ? `\n${items.map(item => `  ${item}`).join('\n')}` : ''}`
  )
console.log(`Library ${library}, backup run ${run}: ${rows.length} rows, ${songIds.length} songs`)
list('Songs to be moved to two versions', report.moved, args.includes('--names'))
list('Not moved: the lead sheet differs from the chart', report.differ)
list("Not moved: the chart is not known to be SongSelect's", report.notSongSelects)
list('Two versions already, the lead sheet version made again', report.remade)
if (readPdfs) {
  list('Lead sheets that read otherwise from their PDF', report.readAgain)
  list('Kept as they were stored: no PDF, or one that cannot be read', report.noPdf)
}
list('Not made again: a lead sheet version with no chart to compare it with', report.noChart)
list('Their lead sheet version becomes the default', report.defaults)
console.log(
  `\nOther rows: ${report.forms} to have the form worked out again, ${report.untouched} as they are`
)
console.log(
  `\nAnnotations found again: ${annotations.found}; with no sure place before: ${annotations.already}`
)
list('Annotations that lose their place', annotations.lost)
console.log(`\nHidden or folded sections kept: ${sections.kept}, for ${sections.people} people`)
list('  where each went', sections.moved)
list('Hidden or folded sections cleared', sections.cleared)
console.log(
  `\n${rows.length} rows become ${after.length}. ${statements.length} statements and ${stored.size} bundles written to ${out}`
)
list('Problems found in trying it on the copy', problems)
if (problems.length) {
  console.log('\nNothing changed.')
  process.exit(1)
}
if (!args.includes('--apply')) {
  console.log('\nA dry run: nothing changed. Run again with --apply to write them.')
  process.exit(0)
}
if (!statements.length) process.exit(0)
const wrangler = (...given: string[]) =>
  execFileSync('npx', ['wrangler', ...given], { stdio: ['ignore', 'ignore', 'inherit'] })
// (first: a row never names a bundle that is not there. One that is stored and not named is harmless, and storing it again changes nothing)
let sent = 0
for (const ref of stored) {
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
  if (++sent % 25 === 0) console.log(`Stored ${sent} of ${stored.size} bundles`)
}
console.log('Applying to the Cloudflare D1 database…')
wrangler('d1', 'execute', 'chordless-teams', '--remote', '--file', file, '--yes')
console.log(
  'Applied. Run `just backup` and this again (a dry run) to see which, if any, a change since left out.'
)
