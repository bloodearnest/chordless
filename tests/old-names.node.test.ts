/** What was stored before January 2027, read by the names things have now (src/js/old-names.ts, src/js/storage-names.ts) */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  activitySummaryNow,
  activityWordNow,
  activityWords,
  entryNow,
  itemBefore,
  overlaysNow,
  settingNow,
  songNow,
  stateNow,
} from '../src/js/old-names.ts'
import { renameStored } from '../src/js/storage-names.ts'

const text = (value: unknown) => JSON.stringify(value)

test('a song, an entry and a state have the names of now, each where it was', () => {
  assert.equal(
    text(songNow({ id: 'a', variantOf: null, title: 'A', variantLabel: 'Original' })),
    '{"id":"a","versionOf":null,"title":"A","versionLabel":"Original"}'
  )
  assert.equal(
    text(entryNow({ songId: 'a', annotations: [1], notes: 'n' })),
    '{"songId":"a","cues":[1],"notes":"n"}'
  )
  assert.equal(
    text(stateNow({ v: 2, annotations: { a: [] }, pitch: 'C' })),
    '{"v":2,"cues":{"a":[]},"pitch":"C"}'
  )
  assert.equal(text(stateNow({ notes: { a: [] }, v: 2 })), '{"cues":{"a":[]},"v":2}')
})

test('what has the names of now is left as it is, and nothing is written over', () => {
  const entry = { songId: 'a', cues: [1] }
  assert.equal(entryNow(entry), entry)
  assert.deepEqual(entryNow({ cues: [1], annotations: [2] }), { cues: [1], annotations: [2] })
  assert.deepEqual(stateNow({ annotations: { a: [1] }, notes: { a: [2] } }), {
    cues: { a: [1] },
    notes: { a: [2] },
  })
  for (const odd of [null, undefined, 'text', 3, [1]]) assert.deepEqual(entryNow(odd), odd)
})

test('the chart colours are renamed inside their text, and no other setting is', () => {
  const was = '{"lyrics":"#111111","annotation_private":"#222222","annotation_tint":"amber"}'
  const is = '{"lyrics":"#111111","cue_private":"#222222","cue_tint":"amber"}'
  assert.equal(settingNow('chart_colours_dark', was), is)
  assert.equal(settingNow('chart_colours_light', is), is)
  assert.equal(settingNow('musician_type', was), was)
  assert.equal(settingNow('chart_colours_dark', 'not json'), 'not json')
  assert.equal(settingNow('chart_colours_dark', null), null)
})

test('all that a person keeps is renamed, and what is not known in it is kept', () => {
  assert.deepEqual(
    overlaysNow({
      settings: { chart_colours_dark: '{"annotation_shared":"#222222"}', pitch: null, later: 1 },
      setlists: {
        a: { state: { v: 2, annotations: { u: [1] } }, local: [{ annotations: [2] }], later: true },
        b: {},
      },
      songs: { u: { annotations: 'another thing' } },
      later: { annotations: 1 },
    }),
    {
      settings: { chart_colours_dark: '{"cue_shared":"#222222"}', pitch: null, later: 1 },
      setlists: {
        a: { state: { v: 2, cues: { u: [1] } }, local: [{ cues: [2] }], later: true },
        b: {},
      },
      songs: { u: { annotations: 'another thing' } },
      later: { annotations: 1 },
    }
  )
})

test('an item is known by every way it can have been written before, and has none where nothing was renamed', () => {
  const now = { state: { v: 2, cues: { u: [1] } }, local: [{ id: 'a', cues: [2] }] }
  assert.deepEqual(itemBefore('setlist:a', now).map(text), [
    '{"state":{"v":2,"annotations":{"u":[1]}},"local":[{"id":"a","annotations":[2]}]}',
    '{"state":{"v":2,"notes":{"u":[1]}},"local":[{"id":"a","annotations":[2]}]}',
  ])
  assert.deepEqual(itemBefore('setlist:a', { state: { v: 2, capos: {} } }), [])
  assert.deepEqual(itemBefore('setting:chart_colours_dark', { value: '{"cue_tint":"amber"}' }), [
    { value: '{"annotation_tint":"amber"}' },
  ])
  assert.deepEqual(itemBefore('setting:chart_colours_dark', { value: '{"lyrics":"#111111"}' }), [])
  assert.deepEqual(itemBefore('setting:chart_colours_dark', {}), [])
  assert.deepEqual(itemBefore('setting:pitch', { value: 'Bb' }), [])
  assert.deepEqual(itemBefore('song:u', { padSetId: 'x' }), [])
})

test('the history says version, and is looked for by both', () => {
  assert.equal(activityWordNow('variant'), 'version')
  assert.equal(activityWordNow('edit'), 'edit')
  assert.deepEqual(activityWords('version'), ['version', 'variant'])
  assert.deepEqual(activityWords('edit'), ['edit'])
  assert.deepEqual(activitySummaryNow({ fields: ['chart', 'variant'], of: 'x' }), {
    fields: ['chart', 'version'],
    of: 'x',
  })
  assert.deepEqual(activitySummaryNow<{ fields?: unknown; of: string }>({ of: 'x' }), { of: 'x' })
})

test('what a device has in its storage is renamed once, and one that cannot be stops nothing', t => {
  const failed = t.mock.method(console, 'error', () => {})
  const kept = new Map(
    Object.entries({
      'state-broken': '{"annotations": not json',
      'state-a': '{"v":2,"annotations":{"u":[1]}}',
      'state-b': '{"v":2,"notes":{"u":[1]}}',
      // (a cue whose words are the old name, and an entry of both)
      'state-c': '{"v":2,"cues":{"u":[{"notes":1}]}}',
      'state-d': '{"v":2,"capos":{}}',
      chart_colours_dark: '{"annotation_tint":"amber"}',
      chart_colours_light: '{"lyrics":"#111111"}',
      font_annotations: 'serif',
      theme: 'dark',
    })
  )
  const written: string[] = []
  const storage = {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => {
      written.push(key)
      kept.set(key, value)
    },
    removeItem: (key: string) => void kept.delete(key),
  }
  const expected = {
    'state-broken': '{"annotations": not json',
    'state-a': '{"v":2,"cues":{"u":[1]}}',
    'state-b': '{"v":2,"cues":{"u":[1]}}',
    'state-c': '{"v":2,"cues":{"u":[{"notes":1}]}}',
    'state-d': '{"v":2,"capos":{}}',
    chart_colours_dark: '{"cue_tint":"amber"}',
    chart_colours_light: '{"lyrics":"#111111"}',
    theme: 'dark',
    font_cues: 'serif',
  }
  renameStored(storage, [...kept.keys(), 'gone'])
  assert.deepEqual(Object.fromEntries(kept), expected)
  assert.deepEqual(written.sort(), ['chart_colours_dark', 'font_cues', 'state-a', 'state-b'])
  assert.equal(failed.mock.callCount(), 1)

  written.length = 0
  renameStored(storage, [...kept.keys()])
  assert.deepEqual(written, [])
  // (a font chosen since is not written over)
  kept.set('font_annotations', 'mono')
  renameStored(storage, ['font_annotations'])
  assert.equal(kept.get('font_cues'), 'serif')
  assert.equal(kept.has('font_annotations'), false)
})
