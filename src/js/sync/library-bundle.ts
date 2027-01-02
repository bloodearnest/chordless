import { chartFields } from '../chart/chart-fields.ts'
import { ChordProParser } from '../chart/parser.ts'
import { tempoBpm } from '../chart/tempo.ts'
import type { ChordProRecord, ScoreRecord, SongRecord } from '../data-types.ts'
import { detailsHere, detailsThere, hashedText, recordFrom } from '../library/song-fields.ts'
import { FROM_LIBRARY, songSource } from '../library/song-origin.ts'
import { normalizeTitle } from '../library/song-title.ts'
import { ulid } from '../ulid.ts'
import { sha256Hex } from '../utils/bytes.ts'
import { hashText } from '../utils/hash.ts'
import type { SpaceSong } from './space-data-types.ts'
import { unknownIn, withUnknown } from './unknown-fields.ts'

export interface SongBundle {
  format: 1
  chordpro: string
  musicxml: string | null
  /** The text before an edit, and its hash then: only on an edited chart */
  base?: string
  editedFrom?: string
  /** The score before an edit: only of an edited one */
  baseMusicxml?: string
}

/** The fields of a bundle that this version of the app knows. The hash goes by their order, so a new one goes last (docs/CENTRAL_STORAGE.md) */
const BUNDLE_FIELDS = {
  format: true,
  chordpro: true,
  musicxml: true,
  base: true,
  editedFrom: true,
  baseMusicxml: true,
} as const satisfies Record<keyof SongBundle, true>

/** Whether a chart was taken by a version of the app that did not know a field of its bundle that this one does: it is taken again, to be read */
export const isFromBefore = (chart: ChordProRecord | undefined) =>
  Object.keys(chart?.unknown ?? {}).some(field => Object.hasOwn(BUNDLE_FIELDS, field))

export interface BundleResponse {
  song: SpaceSong
  bundle: SongBundle
}

/** A song's bundle that this version of the app cannot read: the song stays as it is here, and in the library */
export class UnreadableBundle extends Error {}

export function bundleOf(
  chart: ChordProRecord | undefined,
  score: ScoreRecord | undefined
): SongBundle | null {
  if (!chart) return null
  const known: SongBundle = {
    format: 1,
    chordpro: chart.content,
    musicxml: score?.xml ?? null,
    // (only an edited chart has them, so the bundle of every other is what it was, and so is its hash)
    ...(chart.base !== undefined && chart.editedFrom !== undefined
      ? { base: chart.base, editedFrom: chart.editedFrom }
      : {}),
    ...(score?.base !== undefined ? { baseMusicxml: score.base } : {}),
  }
  return withUnknown(known, chart.unknown)
}

export const bundleHash = (bundle: SongBundle) => sha256Hex(JSON.stringify(bundle))

/** What a song says it came from, not how it reached this device */
function originOf(song: SongRecord): string | null {
  const source = songSource(song.importSource)
  return /^[a-z][a-z0-9-]{0,31}$/.test(source) ? source : null
}

/** The details of a song that are compared with the library's, and hashed: a stored format (see `docs/SYNC_ARCHITECTURE.md`) */
export const metadata = (song: SongRecord) => detailsHere(song, originOf(song))

export const remoteMetadata = detailsThere

export const metadataHash = (value: ReturnType<typeof metadata>) => sha256Hex(hashedText(value))

export async function prepareBundle(
  response: BundleResponse,
  oldScore?: ScoreRecord,
  previous?: SongRecord,
  preserveMetadata = false
) {
  const { song: remote, bundle } = response
  if (
    bundle.format !== 1 ||
    typeof bundle.chordpro !== 'string' ||
    !(bundle.musicxml === null || typeof bundle.musicxml === 'string') ||
    !(bundle.base === undefined || typeof bundle.base === 'string') ||
    !(bundle.editedFrom === undefined || typeof bundle.editedFrom === 'string') ||
    !(bundle.baseMusicxml === undefined || typeof bundle.baseMusicxml === 'string')
  )
    throw new UnreadableBundle('The library returned an invalid song bundle')
  if ((await bundleHash(bundle)) !== remote.contentHash)
    throw new UnreadableBundle('The library song bundle failed its integrity check')
  const parser = new ChordProParser()
  const parsed = parser.parse(bundle.chordpro)
  const now = remote.modifiedAt
  const chordproFileId = previous?.chordproFileId ?? `chordpro-${ulid()}`
  const chartHash = hashText(bundle.chordpro)
  const unknown = unknownIn(bundle, BUNDLE_FIELDS)
  const fields = chartFields(parsed.metadata)
  const sharedMetadataHash = await metadataHash(remoteMetadata(remote))
  // (the library's details, unless this device's own are being kept)
  const theirs = recordFrom(remote)
  const details =
    preserveMetadata && previous ? previous : { ...theirs, key: theirs.key ?? fields.key ?? null }
  const record: SongRecord = {
    ...previous,
    ...details,
    uuid: remote.songUuid,
    chordproFileId,
    titleNormalized: normalizeTitle(details.title),
    author: fields.author ?? null,
    copyright: fields.copyright ?? null,
    originalKey: fields.originalKey ?? null,
    tempo: previous?.tempo ?? tempoBpm(fields.tempo),
    originalTempo: previous?.originalTempo ?? tempoBpm(fields.originalTempo),
    time: fields.time ?? null,
    importDate: previous?.importDate ?? now,
    importUser: previous?.importUser ?? null,
    importSource: details.importSource ?? previous?.importSource ?? FROM_LIBRARY,
    sourceUrl: previous?.sourceUrl ?? null,
    modifiedDate: now,
    contentHash: chartHash,
    version: remote.version,
    ...(remote.deletedAt ? { deletedAt: remote.deletedAt } : {}),
    libraryHash: remote.contentHash,
    libraryMetadataHash: sharedMetadataHash,
  }
  delete record.libraryAttempts
  // (the library's version is what this device has now: nothing clashes)
  delete record.libraryClash
  const chart: ChordProRecord = {
    id: chordproFileId,
    content: bundle.chordpro,
    contentHash: chartHash,
    ...(bundle.base !== undefined && bundle.editedFrom !== undefined
      ? { base: bundle.base, editedFrom: bundle.editedFrom }
      : {}),
    ...(unknown ? { unknown } : {}),
    ...(previous ? {} : { createdDate: now }),
    modifiedDate: now,
  }
  const score: ScoreRecord | null =
    bundle.musicxml === null
      ? null
      : {
          uuid: remote.songUuid,
          xml: bundle.musicxml,
          ...(bundle.baseMusicxml !== undefined ? { base: bundle.baseMusicxml } : {}),
          key: fields.key ?? null,
          createdDate: oldScore?.createdDate ?? now,
          modifiedDate: now,
          contentHash: hashText(bundle.musicxml),
        }
  return { record, chart, score, hash: remote.contentHash }
}
