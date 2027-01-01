import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type { SetlistEntry } from '../src/js/data-types.ts'
import { describeSetlistChange } from '../src/js/sync/setlist-diff.ts'
import { makeEntry, makeSetlist } from './builders.ts'

const song = (id: string, overrides: Partial<SetlistEntry> = {}) =>
  makeEntry({ songId: id, songUuid: `uuid-${id}`, key: 'G', tempo: 90, ...overrides })
const titleOf = (entry: SetlistEntry) => entry.songId.toUpperCase()
const setlist = (songs: SetlistEntry[], overrides = {}) => makeSetlist({ songs, ...overrides })
const describe_ = (before: ReturnType<typeof setlist>, after: ReturnType<typeof setlist>) =>
  describeSetlistChange(before, after, titleOf)

describe('describing what a setlist changed', () => {
  it('is empty for the same setlist', () => {
    const same = setlist([song('a'), song('b')])
    assert.deepEqual(describe_(same, setlist([song('a'), song('b')])), [])
  })

  it('names the songs added and removed', () => {
    assert.deepEqual(describe_(setlist([song('a'), song('b')]), setlist([song('a'), song('c')])), [
      '+ C',
      '− B',
    ])
  })

  it('says when the order changed, but not for an added song alone', () => {
    assert.deepEqual(describe_(setlist([song('a'), song('b')]), setlist([song('b'), song('a')])), [
      'order changed',
    ])
    assert.deepEqual(
      describe_(setlist([song('a'), song('b')]), setlist([song('c'), song('a'), song('b')])),
      ['+ C']
    )
  })

  it('says a key or a tempo that is different, with the song’s title', () => {
    assert.deepEqual(
      describe_(
        setlist([song('a', { key: 'G', tempo: 90 }), song('b', { key: null, tempo: null })]),
        setlist([song('a', { key: 'A', tempo: 100 }), song('b', { key: 'D', tempo: null })])
      ),
      ['A: key G → A', 'A: 90 → 100 BPM', 'B: key — → D']
    )
  })

  it('says the details changed (date, time, type, name, leader)', () => {
    assert.deepEqual(
      describe_(setlist([song('a')]), setlist([song('a')], { date: '2030-01-01' })),
      ['details changed']
    )
    const named = setlist([], { leaderName: 'Visiting Vic' })
    assert.deepEqual(describe_(named, setlist([], { leaderName: null })), ['details changed'])
  })

  it('takes a different chart of the same song for the same song: not one added and one removed', () => {
    assert.deepEqual(
      describe_(setlist([song('a')]), setlist([song('a', { songUuid: 'another-chart' })])),
      ['A: version changed']
    )
  })

  it('takes a missing key, tempo or detail for an empty one', () => {
    const bare = (extra: Partial<SetlistEntry>) =>
      ({ ...song('a'), key: undefined, tempo: undefined, ...extra }) as unknown as SetlistEntry
    assert.deepEqual(
      describe_(setlist([bare({})]), setlist([bare({ key: null, tempo: null })])),
      []
    )
    assert.deepEqual(describe_(setlist([bare({})]), setlist([bare({ key: 'A', tempo: 80 })])), [
      'A: key — → A',
      'A: — → 80 BPM',
    ])
    assert.deepEqual(
      describe_(
        setlist([bare({ key: 'G', tempo: 90 })]),
        setlist([bare({ key: null, tempo: null })])
      ),
      ['A: key G → —', 'A: 90 → — BPM']
    )
    const noName = { ...setlist([]), name: undefined } as unknown as ReturnType<typeof setlist>
    assert.deepEqual(describe_(noName, setlist([], { name: '' })), [])
    assert.deepEqual(describe_(setlist([], { name: '' }), noName), [])
  })

  describe('annotations', () => {
    const annotation = (id: string, text: string) => ({
      id,
      anchor: { kind: 'song' as const },
      body: { kind: 'text' as const, text },
      modified: '',
    })
    const withAnnotations = (...annotations: ReturnType<typeof annotation>[]) =>
      setlist([song('a', { annotations }), song('b')])

    it('says when a song’s annotations changed: added, edited or removed; and when its older note text did', () => {
      const none = withAnnotations()
      assert.deepEqual(describe_(none, withAnnotations(annotation('1', 'softly'))), [
        'A: note changed',
      ])
      assert.deepEqual(
        describe_(
          withAnnotations(annotation('1', 'softly')),
          withAnnotations(annotation('1', 'loudly'))
        ),
        ['A: note changed']
      )
      assert.deepEqual(describe_(withAnnotations(annotation('1', 'softly')), none), [
        'A: note changed',
      ])
      assert.deepEqual(
        describe_(setlist([song('a', { notes: 'x' })]), setlist([song('a', { notes: 'y' })])),
        ['A: note changed']
      )
    })

    it('says cues for those on a line, a bar or a section, apart from the note on the whole song', () => {
      const onSection = {
        ...annotation('2', 'drums in'),
        anchor: { kind: 'section' as const, label: 'Chorus', nth: 0 },
      }
      const withCue = setlist([song('a', { annotations: [onSection] }), song('b')])
      assert.deepEqual(describe_(withAnnotations(), withCue), ['A: cues changed'])
      assert.deepEqual(describe_(withCue, withAnnotations(annotation('1', 'softly'))), [
        'A: note changed',
        'A: cues changed',
      ])
    })

    it('says when a song’s structure changed: copied, edited or taken out', () => {
      const structure = (edited: boolean) => ({ steps: ['v', 'c'], from: 'sheet' as const, edited })
      const none = setlist([song('a')])
      const copied = setlist([song('a', { structure: structure(false) })])
      const edited = setlist([song('a', { structure: structure(true) })])
      assert.deepEqual(describe_(none, copied), ['A: structure changed'])
      assert.deepEqual(describe_(copied, edited), ['A: structure changed'])
      assert.deepEqual(describe_(edited, none), ['A: structure changed'])
      assert.deepEqual(describe_(copied, setlist([song('a', { structure: structure(false) })])), [])
    })

    it('says when a song’s version changed, but not where an older entry names none', () => {
      const plays = (songUuid: string) => setlist([{ ...song('a'), songUuid }])
      assert.deepEqual(describe_(plays('one'), plays('two')), ['A: version changed'])
      assert.deepEqual(describe_(plays(''), plays('two')), [])
    })

    it('treats a song with no note text as one with none, and says when the older note text arrives', () => {
      const bare = { ...song('a'), notes: undefined } as unknown as SetlistEntry
      assert.deepEqual(describe_(setlist([bare]), setlist([{ ...song('a'), notes: '' }])), [])
      assert.deepEqual(describe_(setlist([{ ...song('a'), notes: '' }]), setlist([bare])), [])
      assert.deepEqual(describe_(setlist([bare]), setlist([{ ...song('a'), notes: 'x' }])), [
        'A: note changed',
      ])
    })

    it('treats a song with no annotations as one with none', () => {
      const bare = { ...song('a'), annotations: undefined } as unknown as SetlistEntry
      assert.deepEqual(describe_(setlist([bare]), setlist([{ ...song('a'), annotations: [] }])), [])
    })

    it('says nothing for the same annotations in another order, or for none to none', () => {
      assert.deepEqual(
        describe_(
          withAnnotations(annotation('1', 'a'), annotation('2', 'b')),
          withAnnotations(annotation('2', 'b'), annotation('1', 'a'))
        ),
        []
      )
      assert.deepEqual(describe_(withAnnotations(), setlist([song('a'), song('b')])), [])
    })
  })
})
