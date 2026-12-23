/** A song's structure in a setlist: a copy of one of the library's (src/js/setlist-structure.ts) */
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type { SetlistEntry } from '../src/js/data-types.ts'
import {
  copyOfStructure,
  defaultStructure,
  editedStructure,
  readStructure,
  structureOrder,
} from '../src/js/setlist-structure.ts'
import { localRecord, sharedRecord } from '../src/js/space-data-records.ts'
import type { SpaceSetlist } from '../src/js/space-data-types.ts'
import { makeEntry, makeSetlist } from './builders.ts'

const form = (
  structure: 'sheet' | 'chart' | 'edited',
  structures: Record<string, { steps: unknown } | null> = {}
) => ({
  v: 2,
  structures: { sheet: null, chart: { steps: ['v', 'c'] }, edited: null, ...structures },
  default: { structure, by: 'code' },
})

describe('the structure a song is added to a setlist with', () => {
  it('is a copy of the library’s default', () => {
    const sheet = { steps: ['v', 'c', 'v', 'c'], sure: true }
    assert.deepEqual(defaultStructure(form('sheet', { sheet })), {
      steps: ['v', 'c', 'v', 'c'],
      from: 'sheet',
      edited: false,
    })
    const edited = { steps: ['c', 'v'] }
    assert.deepEqual(defaultStructure(form('edited', { edited }))?.from, 'edited')
  })

  it('is the chart’s where the default names one the song has not', () => {
    assert.deepEqual(defaultStructure(form('sheet')), {
      steps: ['v', 'c'],
      from: 'chart',
      edited: false,
    })
    assert.deepEqual(defaultStructure({ ...form('chart'), default: undefined })?.from, 'chart')
  })

  it('is none with no form, a form of no version this knows, or no steps', () => {
    for (const none of [
      undefined,
      null,
      'form',
      { v: 3 },
      { v: 2 },
      form('chart', { chart: { steps: [] } }),
    ]) {
      assert.equal(defaultStructure(none), undefined)
    }
    assert.equal(defaultStructure(form('chart', { chart: { steps: ['v', ''] } })), undefined)
  })

  it('is a first version form’s one order: the person’s, the sheet’s or the guess', () => {
    const v1 = (from: string, confirmed = false) => ({
      v: 1,
      flow: { steps: ['v'], from, confirmed },
    })
    assert.equal(defaultStructure(v1('person'))?.from, 'edited')
    assert.equal(defaultStructure(v1('sheet', true))?.from, 'edited')
    assert.equal(defaultStructure(v1('sheet'))?.from, 'sheet')
    assert.equal(defaultStructure(v1('guess'))?.from, 'chart')
    assert.equal(defaultStructure({ v: 1 }), undefined)
  })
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

describe('the order a song is drawn in, from its structure', () => {
  const at = (id: string, ...places: number[]) => ({
    id,
    name: id,
    kind: 'verse',
    words: true,
    chart: places.map(place => ({ label: id, at: place, relation: 'same' })),
    sheet: [],
  })
  const form = {
    v: 2,
    // (the chorus written twice in the chart, at 1 and 3; an intro only the sheet has)
    sections: [at('v', 0), at('c', 1, 3), at('b', 2), at('intro')],
    structures: { sheet: null, chart: { steps: ['v', 'c', 'b'] }, edited: null },
    default: { structure: 'chart', by: 'code' },
  }
  const structure = (...steps: string[]) => ({ steps, from: 'chart' as const, edited: true })

  it('is each step’s place in the chart, a section sung again straight after itself once with its times', () => {
    assert.deepEqual(structureOrder(structure('intro', 'v', 'c', 'c', 'b', 'c', 'c', 'c'), form), [
      { index: 0, times: 1 },
      { index: 1, times: 2 },
      { index: 2, times: 1 },
      // (its second time: its second place in the chart)
      { index: 3, times: 3 },
    ])
  })

  it('takes a section’s last place in the chart where it is sung more times than the chart writes it', () => {
    assert.deepEqual(structureOrder(structure('c', 'v', 'c', 'v', 'c'), form), [
      { index: 1, times: 1 },
      { index: 0, times: 1 },
      { index: 3, times: 1 },
      { index: 0, times: 1 },
      { index: 3, times: 1 },
    ])
  })

  it('is none with no structure, no form, or nothing of the chart in it: the chart as written', () => {
    assert.equal(structureOrder(undefined, form), null)
    assert.equal(structureOrder(structure('v'), null), null)
    assert.equal(structureOrder(structure('v'), { v: 1 }), null)
    assert.equal(structureOrder(structure('intro', 'gone'), form), null)
    assert.equal(structureOrder(structure('v'), { v: 2, sections: [{ id: 'v' }] }), null)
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
