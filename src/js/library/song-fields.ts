/**
 * What each field of a song is, said once: which are its details, that the library has too and a sync compares, and which a backup holds.
 * A field added to `SpaceSong` or `SongRecord` does not compile until it is said here what it is. (That each way of copying a song keeps it
 * is `tests/song-copies.test.ts`'s to say.)
 */
import type { SongRecord } from '../data-types.ts'
import type { SpaceSong } from '../sync/space-data-types.ts'

/**
 * The fields of a song as the library has it: what a detail is called on this device, and null for what is no detail. The details are
 * hashed in this order, and the hash is kept on every device, so this is a stored format (`tests/library-metadata-hash.node.test.ts`):
 * those that are `always` in it are the ones it began with, and one that is added is there only `whenSet`, last, so that the hash of a
 * song without it stays what it was.
 */
const LIBRARY = {
  songUuid: null,
  songId: { here: 'id', hashed: 'always' },
  title: { here: 'title', hashed: 'always' },
  ccli: { here: 'ccliNumber', hashed: 'always' },
  key: { here: 'key', hashed: 'always' },
  licence: { here: 'licence', hashed: 'always' },
  isDefault: { here: 'isDefault', hashed: 'always' },
  versionOf: { here: 'versionOf', hashed: 'always' },
  versionLabel: { here: 'versionLabel', hashed: 'always' },
  importSource: { here: 'importSource', hashed: 'whenSet' },
  generator: { here: 'generator', hashed: 'whenSet' },
  detection: { here: 'detection', hashed: 'whenSet' },
  form: { here: 'form', hashed: 'whenSet' },
  hasScore: null,
  contentHash: null,
  version: null,
  modifiedAt: null,
  deletedAt: null,
} as const satisfies Record<
  keyof SpaceSong,
  { here: keyof SongRecord; hashed: 'always' | 'whenSet' } | null
>

/**
 * The fields of a song's record on this device, and what a backup does with each: `content` is what the song says of itself, which putting
 * a space back to a backup compares and replaces; `kept` is in a backup too, with a rule of its own (`space-restore.ts`); and
 * `here` is this device's, or between it and the library, and is in no backup.
 */
const RECORD = {
  uuid: 'kept',
  id: 'content',
  versionOf: 'content',
  isDefault: 'content',
  versionLabel: 'content',
  ccliNumber: 'content',
  title: 'content',
  titleNormalized: 'content',
  author: 'content',
  copyright: 'content',
  key: 'content',
  originalKey: 'content',
  tempo: 'content',
  originalTempo: 'content',
  time: 'content',
  importDate: 'content',
  importUser: 'content',
  importSource: 'content',
  sourceUrl: 'content',
  licence: 'content',
  modifiedDate: 'kept',
  deletedAt: 'kept',
  generator: 'kept',
  detection: 'kept',
  form: 'kept',
  chordproFileId: 'here',
  contentHash: 'here',
  created: 'here',
  metadataChangedAt: 'here',
  deletionChange: 'here',
  version: 'here',
  libraryHash: 'here',
  libraryMetadataHash: 'here',
  libraryAttempts: 'here',
  libraryClash: 'here',
} as const satisfies Record<keyof SongRecord, 'content' | 'kept' | 'here'>

type Detail<Hashed> = {
  [Field in keyof typeof LIBRARY]: (typeof LIBRARY)[Field] extends { hashed: Hashed }
    ? Field
    : never
}[keyof typeof LIBRARY]
type RecordField<Kind> = {
  [Field in keyof typeof RECORD]: (typeof RECORD)[Field] extends Kind ? Field : never
}[keyof typeof RECORD]

const detailsThatAre = <Hashed extends 'always' | 'whenSet'>(hashed: Hashed) =>
  (Object.keys(LIBRARY) as (keyof typeof LIBRARY)[]).filter(
    (field): field is Detail<Hashed> => LIBRARY[field]?.hashed === hashed
  )
const ALWAYS = detailsThatAre('always')
const WHEN_SET = detailsThatAre('whenSet')

/** The fields of a record that putting a space back to a backup compares */
export const CONTENT_FIELDS = (Object.keys(RECORD) as (keyof typeof RECORD)[]).filter(
  (field): field is RecordField<'content'> => RECORD[field] === 'content'
)
const BACKUP_FIELDS = (Object.keys(RECORD) as (keyof typeof RECORD)[]).filter(
  (field): field is RecordField<'content' | 'kept'> => RECORD[field] !== 'here'
)

/** A song's record as a backup holds it */
export type BackupSong = Pick<SongRecord, RecordField<'content' | 'kept'>>

export const forBackup = (song: SongRecord) =>
  Object.fromEntries(
    BACKUP_FIELDS.filter(field => field !== 'deletedAt' || song.deletedAt).map(field => [
      field,
      song[field],
    ])
  ) as BackupSong

/** The details of a song, by the library's names for them: those that are always there, and any others it has */
export type SongDetails = Pick<SpaceSong, Detail<'always'>> &
  Partial<Pick<SpaceSong, Detail<'whenSet'>>>

/** The details as they are compared and hashed, of a song whose fields are read with `read` */
function details(read: (field: Detail<'always' | 'whenSet'>) => unknown): SongDetails {
  const all: [string, unknown][] = ALWAYS.map(field => [field, read(field)])
  for (const field of WHEN_SET) {
    const value = read(field)
    if (value || typeof value === 'number') all.push([field, value])
  }
  return Object.fromEntries(all) as SongDetails
}

/** The details of a song of this device; `importSource` is where it says it came from, which is not how it reached this device */
export const detailsHere = (song: SongRecord, importSource: string | null): SongDetails =>
  details(field => {
    if (field === 'importSource') return importSource
    const value = song[LIBRARY[field].here]
    return field === 'licence' ? (value ?? null) : value
  })

/** The details of a song of the library */
export const detailsThere = (song: SpaceSong): SongDetails => details(field => song[field])

/**
 * The text of a song's details that is hashed. Every device remembers the hash, so a detail is in the text by the name it was first hashed by
 * for ever: what a version is of, and its label, were a "variant"'s until January 2027
 */
const HASHED_AS: Record<string, string> = { versionOf: 'variantOf', versionLabel: 'variantLabel' }
export const hashedText = (details: Partial<SongDetails>): string =>
  JSON.stringify(
    Object.fromEntries(
      Object.entries(details).map(([field, value]) => [HASHED_AS[field] ?? field, value])
    )
  )

/** Of a song's details, the ones the hash began with */
export const firstDetails = (all: SongDetails) =>
  Object.fromEntries(ALWAYS.map(field => [field, all[field]])) as Pick<SpaceSong, Detail<'always'>>

/** What the library says of a song, as fields of its record here: one it does not say of those that were added is left out, to stay as it is */
export function recordFrom(song: SpaceSong) {
  const said = WHEN_SET.filter(field =>
    // (a song whose origin the library does not know keeps the one it has here; the rest it clears by saying null)
    field === 'importSource' ? song[field] : song[field] !== undefined
  )
  return Object.fromEntries(
    [...ALWAYS, ...said].map(field => [LIBRARY[field].here, song[field]])
  ) as Pick<SongRecord, (typeof LIBRARY)[Detail<'always'>]['here']> &
    Partial<Pick<SongRecord, Detail<'whenSet'>>>
}

/** How a chart was made, what was found of it and its form, as they are sent: the Worker keeps one that is not said, and clears one that is null */
export const sentAsTheyAre = (song: SongRecord) =>
  Object.fromEntries(
    WHEN_SET.filter(field => field !== 'importSource' && song[field] !== undefined).map(field => [
      field,
      song[field],
    ])
  ) as Partial<Pick<SpaceSong, Detail<'whenSet'>>>
