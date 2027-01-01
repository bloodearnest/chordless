/** The Worker on `library_songs` before and after migration 0042 renames two of its columns (worker/src/version-columns.ts) */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setup } from './library-activity-setup.ts'
import { libraryRequest } from './library-request.ts'
import { nameVersionColumns } from './rename-version-columns.ts'

type Song = { songUuid: string; variantOf: string | null; variantLabel: string; version: number }

const LIBRARY = '/api/libraries/lib/songs'

// (the last is a deploy: the song is there from before, and the columns are renamed under the Worker)
for (const [before, after] of [
  ['variant', 'variant'],
  ['version', 'version'],
  ['variant', 'version'],
] as const)
  test(`a version is added, changed, read and kept by a restore: columns "${before}", then "${after}"`, async () => {
    const { sql, meta, put, call } = setup()
    nameVersionColumns(sql, before)
    const acoustic = { ...meta, isDefault: false, variantOf: 's1', variantLabel: 'Acoustic' }
    assert.equal((await put('writer', 's1', null, meta, 'one')).status, 201)
    assert.equal((await put('writer', 's2', null, acoustic, 'two')).status, 201)

    nameVersionColumns(sql, after)
    const songs = async () => {
      const answer = await call(libraryRequest, 'reader', 'GET', LIBRARY)
      assert.equal(answer.status, 200)
      const { songs } = (await answer.json()) as { songs: Song[] }
      return Object.fromEntries(
        songs.map(each => [each.songUuid, [each.variantOf, each.variantLabel, each.version]])
      )
    }
    assert.deepEqual(await songs(), { s1: [null, '', 1], s2: ['s1', 'Acoustic', 1] })

    // (the same again is no change, and another name is one)
    assert.equal((await put('writer', 's2', 1, acoustic, 'two')).status, 200)
    assert.deepEqual((await songs()).s2, ['s1', 'Acoustic', 1])
    const quiet = { ...acoustic, variantLabel: 'Quiet' }
    assert.equal((await put('writer', 's2', 1, quiet, 'two')).status, 200)
    assert.equal(
      (await put('writer', 's3', null, { ...quiet, variantLabel: '' }, 'three')).status,
      201
    )
    assert.equal((await put('writer', 's1', 1, meta, 'one again')).status, 200)
    assert.deepEqual(await songs(), {
      s1: [null, '', 2],
      s2: ['s1', 'Quiet', 2],
      s3: ['s1', '', 1],
    })

    const history = `${LIBRARY}/s1/history`
    const { entries } = (await (await call(libraryRequest, 'admin', 'GET', history)).json()) as {
      entries: { id: string }[]
    }
    const restored = await call(
      libraryRequest,
      'admin',
      'POST',
      `${history}/${entries.at(-1)?.id}/restore`,
      { baseVersion: 2, keepAsVariant: { label: 'Kept' } }
    )
    assert.equal(restored.status, 200)
    const { variant: kept } = (await restored.json()) as { variant: Song }
    assert.deepEqual((await songs())[kept.songUuid], ['s1', 'Kept', 1])
  })
