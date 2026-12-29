/** One entry a song, whatever versions it has (song-choice.ts): which are listed, what a search finds, and when there is nothing to ask */
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { ChordProParser } from '../src/js/chart/parser.ts'
import type { SongWithContent } from '../src/js/data-types.ts'
import {
  findSongs,
  lacksLeadSheet,
  listVersions,
  onlyVersion,
} from '../src/js/library/song-choice.ts'
import { LEAD_SHEET_SOURCE } from '../src/js/library/song-source.ts'

const agree = { key: true, sections: [{ label: 'Verse', differences: 0, variations: 3 }] }
const differ = { key: true, sections: [{ label: 'Verse', differences: 1 }] }

const version = (uuid: string, over: Partial<SongWithContent> = {}, words = 'Plain words') =>
  ({
    uuid,
    id: 'ccli-1',
    title: 'Alpha',
    artist: 'Ann',
    variantLabel: 'Original',
    variantOf: null,
    isDefault: false,
    importSource: 'songselect',
    spaceId: 'home',
    parsed: new ChordProParser().parse(`{title: Alpha}\n\n[G]${words}`),
    ...over,
  }) as SongWithContent

const uuids = (songs: SongWithContent[] | undefined) => songs?.map(song => song.uuid)

describe('lacksLeadSheet', () => {
  const none = new Set<string>()
  const lacks = (versions: SongWithContent[], scored: ReadonlySet<string> = none) =>
    findSongs(versions).map(song => lacksLeadSheet(song, scored))

  it('is a song none of whose versions is of a lead sheet, or has notation', () => {
    const chart = version('chart', { isDefault: true })
    const sheet = version('sheet', { importSource: LEAD_SHEET_SOURCE, variantOf: 'chart' })
    assert.deepEqual(lacks([chart]), [true])
    assert.deepEqual(lacks([chart, version('other', { variantOf: 'chart' })]), [true])
    assert.deepEqual(lacks([chart, sheet]), [false])
    assert.deepEqual(lacks([chart], new Set(['chart'])), [false])
    // (whether the chart is listed, or behind the lead sheet that says the same)
    assert.deepEqual(lacks([{ ...chart, detection: agree }, sheet]), [false])
  })

  it('is not said of a song shared with this device, or one that is not all on it', () => {
    const source = { by: 'Ann' } as unknown as SongWithContent['source']
    assert.equal(lacksLeadSheet(version('chart', { source }), none), false)
    assert.equal(lacksLeadSheet(version('chart', { missing: true }), none), false)
    assert.equal(lacksLeadSheet(version('chart'), none), true)
  })
})

describe('listVersions', () => {
  const sheet = (over: Partial<SongWithContent> = {}) =>
    version('sheet', {
      importSource: LEAD_SHEET_SOURCE,
      isDefault: true,
      detection: agree,
      ...over,
    })
  const listed = (...versions: SongWithContent[]) => {
    const { listed, behind } = listVersions(versions)
    return [uuids(listed), uuids(behind)]
  }

  it('puts a SongSelect chart behind the lead sheet that says the same, whichever of the two is linked to the other', () => {
    assert.deepEqual(listed(version('chart', { variantOf: 'sheet' }), sheet()), [
      ['sheet'],
      ['chart'],
    ])
    assert.deepEqual(
      listed(
        version('chart', { detection: agree }),
        sheet({ variantOf: 'chart', detection: null })
      ),
      [['sheet'], ['chart']]
    )
  })

  it('lists both, the default first, where they differ, or nothing says that they agree', () => {
    const chart = version('chart', { variantOf: 'sheet' })
    assert.deepEqual(listed(chart, sheet({ detection: differ })), [['sheet', 'chart'], []])
    assert.deepEqual(listed(chart, sheet({ detection: null })), [['sheet', 'chart'], []])
    assert.deepEqual(listed({ ...chart, detection: differ }, sheet()), [['sheet', 'chart'], []])
  })

  it('lists a chart that is the default, one that is not linked, and one whose lead sheet is not on the device', () => {
    const chart = version('chart', { variantOf: 'sheet' })
    assert.deepEqual(listed(sheet({ isDefault: false }), { ...chart, isDefault: true }), [
      ['chart', 'sheet'],
      [],
    ])
    assert.deepEqual(listed(sheet(), version('chart')), [['sheet', 'chart'], []])
    assert.deepEqual(listed(sheet({ missing: true }), chart), [['sheet', 'chart'], []])
  })

  it('lists the default first, then the most recently used, and those never used last', () => {
    assert.deepEqual(
      listed(
        version('never', { lastUsed: null }),
        version('old', { lastUsed: '2026-01-04' }),
        version('new', { lastUsed: '2026-11-01' }),
        version('default', { isDefault: true, lastUsed: null })
      ),
      [['default', 'new', 'old', 'never'], []]
    )
  })

  it('lists every version that a person made, linked or not', () => {
    const made = version('mine', { variantOf: 'sheet', importSource: 'editor' })
    assert.deepEqual(listed(sheet(), made), [['sheet', 'mine'], []])
  })
})

describe('findSongs', () => {
  const alpha = version('a', { isDefault: true })
  const acoustic = version('a2', { variantLabel: 'Acoustic', variantOf: 'a' }, 'Other lyrics here')
  const beta = version('b', { id: 'ccli-2', title: 'Beta', isDefault: true })

  it('is one entry a song, its default version, with its versions, in the order given', () => {
    const songs = findSongs([acoustic, beta, alpha])
    assert.deepEqual(uuids(songs), ['a', 'b'])
    assert.deepEqual(uuids(songs[0]?.versions?.listed), ['a', 'a2'])
    assert.deepEqual(songs[0]?.versions?.found, [])
  })

  it('keeps the same song of two spaces, and of another database, apart', () => {
    const there = version('t', { spaceId: 'team' })
    const elsewhere = version('e', { source: { dbId: 'other', label: 'Other' } })
    assert.deepEqual(uuids(findSongs([alpha, there, elsewhere])), ['a', 't', 'e'])
  })

  it('stands for the song with a version that is on the device, or the default where none is', () => {
    const gone = { ...alpha, missing: true }
    assert.equal(findSongs([gone, acoustic])[0]?.uuid, 'a2')
    assert.equal(findSongs([gone, { ...acoustic, missing: true }])[0]?.uuid, 'a')
  })

  it('says where the version it shows is from', () => {
    const badge = (...versions: SongWithContent[]) => findSongs(versions)[0]?.badge
    assert.equal(badge(alpha, acoustic), 'songselect')
    const mine = { ...acoustic, isDefault: true, importSource: 'editor' }
    assert.equal(badge({ ...alpha, isDefault: false }, mine), 'based-on')
    assert.equal(badge({ ...alpha, importSource: 'file' }), null)
  })

  it('was last played when any of its versions was', () => {
    const played = (date: string) => ({ date, leader: 'Jo', key: 'G' })
    const [song] = findSongs([
      alpha,
      { ...acoustic, lastUsageInfo: played('2026-02-01') },
      { ...acoustic, uuid: 'a3', lastUsageInfo: played('2026-03-01') },
    ])
    assert.equal(song?.lastUsageInfo?.date, '2026-03-01')
  })

  it('finds a song by the name of one version, or by words only it has, and says which', () => {
    for (const search of ['acoustic', 'other lyrics']) {
      const [song, ...others] = findSongs([alpha, acoustic, beta], search)
      assert.deepEqual(others, [])
      assert.equal(song?.uuid, 'a')
      assert.equal(song?.foundIn?.uuid, 'a2')
      assert.deepEqual(song?.versions?.found, ['a2'])
    }
  })

  it('marks no version where all of them match, and has the best match first', () => {
    const songs = findSongs(
      [version('w', { id: 'ccli-3', title: 'Not alpha' }), alpha, acoustic],
      'alpha'
    )
    assert.deepEqual(uuids(songs), ['a', 'w'])
    assert.deepEqual(songs[0]?.versions?.found, [])
    assert.deepEqual(findSongs([alpha, acoustic], 'zzzz'), [])
  })

  it('is all of them for a search of nothing but spaces', () => {
    assert.deepEqual(uuids(findSongs([alpha, acoustic, beta], '  ')), ['a', 'b'])
  })
})

describe('onlyVersion', () => {
  it('is the version itself where the song lists one, also with another behind it, and none where there is a choice', () => {
    const alone = version('a', { isDefault: true })
    assert.equal(onlyVersion(findSongs([alone])[0] as SongWithContent), alone)
    const sheet = version('s', {
      importSource: LEAD_SHEET_SOURCE,
      isDefault: true,
      detection: agree,
    })
    const pair = findSongs([sheet, version('c', { variantOf: 's' })])[0] as SongWithContent
    assert.equal(onlyVersion(pair), sheet)
    assert.equal(onlyVersion(findSongs([alone, version('b')])[0] as SongWithContent), null)
  })

  it('is the song, where it is a version and not an entry of the list', () => {
    const alone = version('a')
    assert.equal(onlyVersion(alone), alone)
  })
})
