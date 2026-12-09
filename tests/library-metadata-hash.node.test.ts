/**
 * The hash of a song's details is kept on every device (`libraryMetadataHash`: what the device and the library last agreed
 * on) and compared with a new one at every sync, so what goes into it is a stored format, as the shape of a record is.
 * Changing it makes every song a device has not touched look edited here: with the library's copy changed too, a conflict
 * that never clears (5 Dec 2026: the origin fields were added to the hash).
 *
 * If one of these fails, you have changed what is hashed. Do not update the numbers to make it pass: keep the old
 * definition as a `legacy…` hash that the compare also tries (see `legacyMetadataHash`), add it to PAST_DEFINITIONS below
 * with the hash it gave, and say so in docs/SYNC_ARCHITECTURE.md.
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { SongRecord } from '../src/js/data-types.ts'
import {
  legacyMetadataHash,
  metadata,
  metadataHash,
  remoteMetadata,
} from '../src/js/library-song-sync.ts'
import type { SpaceSong } from '../src/js/space-data-types.ts'
import { sha256Hex } from '../src/js/utils/bytes.ts'
import { makeSong } from './builders.ts'

const song = (overrides: Record<string, unknown> = {}): SongRecord =>
  makeSong({
    uuid: 'u1',
    id: 'ccli-1',
    title: 'Who Else',
    ccliNumber: '1',
    key: 'Ab',
    isDefault: true,
    variantLabel: 'Original',
    importSource: 'songselect',
    ...overrides,
  } as never) as unknown as SongRecord

/** What the details hashed as when only these were in them: before the origin fields (to 4 Dec 2026) */
const BEFORE_ORIGIN = '0569e53fa897c2fcedac5eb1d1b45777dccb951ad391ddfaa131316f21e3f456'

/** Every definition of the details hash that a device may still remember, with what it gave for `song()`. The newest is the current one. */
const PAST_DEFINITIONS: {
  name: string
  hash: (value: SongRecord) => Promise<string>
  golden: string
}[] = [
  {
    name: 'before the origin fields',
    hash: value => legacyMetadataHash(metadata(value)),
    golden: BEFORE_ORIGIN,
  },
]

test('the details hash of a song is what it was: changing what is hashed breaks every device that has not synced since', async () => {
  const expected = {
    withOrigin: '1dc616749ffe36cdfe443ebe7ebe2fc1e3f84d9005b7833e037f5687baac4761',
    withoutOrigin: '0569e53fa897c2fcedac5eb1d1b45777dccb951ad391ddfaa131316f21e3f456',
  }
  assert.equal(await metadataHash(metadata(song())), expected.withOrigin)
  assert.equal(
    await metadataHash(metadata(song({ importSource: null }))),
    expected.withoutOrigin,
    'a song with no origin hashes as it always did'
  )
})

test('the library’s side of a song hashes the same as the device’s side of the same song', async () => {
  const remote: SpaceSong = {
    songUuid: 'u1',
    songId: 'ccli-1',
    title: 'Who Else',
    ccli: '1',
    key: 'Ab',
    licence: null,
    isDefault: true,
    variantOf: null,
    variantLabel: 'Original',
    importSource: 'songselect',
  } as SpaceSong
  assert.equal(await metadataHash(remoteMetadata(remote)), await metadataHash(metadata(song())))
})

for (const past of PAST_DEFINITIONS) {
  test(`a song is the same as when the details hashed ${past.name}`, async () => {
    for (const origin of ['songselect', 'manual', 'central-library', null]) {
      assert.equal(
        await past.hash(song({ importSource: origin })),
        past.golden,
        `the hash of a song from ${origin ?? 'nowhere'} is what that definition gave`
      )
    }
  })
}

test('the old hash is of the same fields, in the same order, as it was', async () => {
  assert.equal(
    await legacyMetadataHash(metadata(song())),
    await sha256Hex(
      JSON.stringify({
        songId: 'ccli-1',
        title: 'Who Else',
        ccli: '1',
        key: 'Ab',
        licence: null,
        isDefault: true,
        variantOf: null,
        variantLabel: 'Original',
      })
    )
  )
})
