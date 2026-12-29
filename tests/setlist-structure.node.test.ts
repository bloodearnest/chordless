/** A song's structure in a setlist: a copy of one of the library's (src/js/chart/setlist-structure.ts) */
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  copyOfStructure,
  editedStructure,
  readStructure,
} from '../src/js/chart/setlist-structure.ts'
import type { SetlistEntry } from '../src/js/data-types.ts'
import { localRecord, sharedRecord } from '../src/js/sync/space-data-records.ts'
import type { SpaceSetlist } from '../src/js/sync/space-data-types.ts'
import { makeEntry, makeSetlist } from './builders.ts'

const form = (
  structure: 'sheet' | 'chart' | 'edited',
  structures: Record<string, { steps: unknown } | null> = {}
) => ({
  v: 3,
  structures: { sheet: null, chart: { steps: ['v', 'c'] }, edited: null, ...structures },
  default: { structure, by: 'code' },
})

describe('a structure a leader sets', () => {
  it('starts from a copy of one of the song’s structures, by name', () => {
    const sheet = { steps: ['v', 'c', 'c'], sure: true }
    assert.deepEqual(copyOfStructure(form('chart', { sheet }), 'sheet'), {
      steps: ['v', 'c', 'c'],
      from: 'sheet',
      edited: false,
    })
    assert.equal(copyOfStructure(form('chart'), 'edited'), undefined)
    assert.equal(copyOfStructure({ v: 1 }, 'chart'), undefined)
    assert.equal(copyOfStructure({ ...form('chart'), v: 2 }, 'chart'), undefined)
  })

  it('is edited where its steps change, and stays so', () => {
    const copy = { steps: ['v', 'c'], from: 'chart' as const, edited: false }
    assert.deepEqual(editedStructure(copy, ['v', 'c']), copy)
    assert.deepEqual(editedStructure(copy, ['v', 'c', 'c']), {
      ...copy,
      steps: ['v', 'c', 'c'],
      edited: true,
    })
    assert.deepEqual(editedStructure(copy, ['c', 'v']).edited, true)
    assert.equal(editedStructure({ ...copy, edited: true }, ['v', 'c']).edited, true)
  })
})

describe('a structure read back', () => {
  it('is one with steps and a structure it came from', () => {
    assert.deepEqual(readStructure({ steps: ['v'], from: 'chart', edited: true }), {
      steps: ['v'],
      from: 'chart',
      edited: true,
    })
    assert.equal(readStructure({ steps: ['v'], from: 'chart' })?.edited, false)
  })

  it('is none where it is not one', () => {
    for (const not of [
      undefined,
      'v',
      { steps: 'v', from: 'chart' },
      { steps: ['v'], from: 'x' },
    ]) {
      assert.equal(readStructure(not), undefined)
    }
  })
})

describe('a setlist’s structures in the Cloudflare D1 database', () => {
  const structure = { steps: ['v', 'c'], from: 'sheet' as const, edited: true }
  const setlist = (songs: SetlistEntry[]) =>
    makeSetlist({ id: 's', date: '2026-12-21', createdDate: '2026-12-21T00:00:00Z', songs })

  it('go in the entry’s extra, and come back as the entry’s structure', () => {
    const entry = makeEntry({ songId: 'a', songUuid: 'ua', structure, spaceDataExtra: { kept: 1 } })
    const record = sharedRecord('setlist', setlist([entry])) as SpaceSetlist
    assert.deepEqual(record.songs[0]?.extra, { kept: 1, structure })
    const back = localRecord('setlist', record, setlist([entry])) as { songs: SetlistEntry[] }
    assert.deepEqual(back.songs[0]?.structure, structure)
    assert.deepEqual(back.songs[0]?.spaceDataExtra, { kept: 1 })
  })

  it('stay in the extra as they came where this app cannot read them', () => {
    const record = sharedRecord('setlist', setlist([makeEntry({ songId: 'a' })])) as SpaceSetlist
    const later = { steps: ['v'], from: 'a newer kind' }
    const song = {
      ...(record.songs[0] as SpaceSetlist['songs'][number]),
      extra: { structure: later },
    }
    const back = localRecord('setlist', { ...record, songs: [song] }) as { songs: SetlistEntry[] }
    assert.equal(back.songs[0]?.structure, undefined)
    const again = sharedRecord(
      'setlist',
      makeSetlist({ ...back, songs: back.songs })
    ) as SpaceSetlist
    assert.deepEqual(again.songs[0]?.extra, { structure: later })
  })
})
