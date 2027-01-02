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
import { hashedText } from '../src/js/library/song-fields.ts'
import {
  legacyMetadataHash,
  metadata,
  metadataHash,
  remoteMetadata,
} from '../src/js/sync/library-song-sync.ts'
import type { SpaceSong } from '../src/js/sync/space-data-types.ts'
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
    versionLabel: 'Original',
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

/** A song with everything that is in the details, and what they are said in: the text that is hashed, in its order */
const WHOLE = {
  licence: '123456',
  versionOf: 'u0',
  isDefault: false,
  importSource: 'songselect-lead-sheet',
  generator: 4,
  detection: { detector: 1 },
  form: { v: 3, structures: { edited: { steps: ['a'] } } },
}
const WHOLE_TEXT =
  '{"songId":"ccli-1","title":"Who Else","ccli":"1","key":"Ab","licence":"123456","isDefault":false,"variantOf":"u0","variantLabel":"Original","importSource":"songselect-lead-sheet","generator":4,"detection":{"detector":1},"form":{"v":3,"structures":{"edited":{"steps":["a"]}}}}'

test('the details of a song with all of them are what they were, in the same order, on both sides', () => {
  const { id: songId, ccliNumber: ccli, title, key, versionLabel } = song()
  const remote = {
    songUuid: 'u1',
    songId,
    ccli,
    title,
    key,
    versionLabel,
    ...WHOLE,
  } as unknown as SpaceSong
  assert.equal(hashedText(metadata(song(WHOLE))), WHOLE_TEXT)
  assert.equal(hashedText(remoteMetadata(remote)), WHOLE_TEXT)
})

test('a detail that is not set is said, or left out, as it was', () => {
  const none = { importSource: null, generator: null, detection: null, form: null }
  assert.equal(
    hashedText(metadata(song({ ...none, key: null, licence: undefined }))),
    '{"songId":"ccli-1","title":"Who Else","ccli":"1","key":null,"licence":null,"isDefault":true,"variantOf":null,"variantLabel":"Original"}'
  )
  // (an old record that never had a key is not one that says it has none)
  assert.equal('key' in JSON.parse(JSON.stringify(metadata(song({ key: undefined })))), false)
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
    versionOf: null,
    versionLabel: 'Original',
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
