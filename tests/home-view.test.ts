import { expect } from '@open-wc/testing'
import type { Setlist } from '../src/js/data-types.ts'
import { groupSetlistsByMonth, homeTabOrder, setlistRow } from '../src/js/views/home-view.ts'
import { views } from '../src/js/views/registry.ts'
import { makeEntry, makeSetlist } from './builders.ts'

const { describe, it } = window

const setlist = (id: string, date: string, songs: string[] = []) =>
  makeSetlist({
    id,
    date,
    type: 'sunday-am',
    songs: songs.map((songId, order) => makeEntry({ songId, order })),
  })

describe('groupSetlistsByMonth', () => {
  const today = '2026-03-10'
  const rows = (...dates: string[]) =>
    dates.map((date, at) => setlistRow(setlist(`s${at}`, date, ['x'])))
  const ids = (group: { setlists: { id: string }[] }) => group.setlists.map(item => item.id)

  it('puts today and the future first, then the past by month, newest first', () => {
    const groups = groupSetlistsByMonth(
      rows('2026-03-10', '2026-06-14', '2026-02-01', '2025-12-21', '2026-03-01'),
      today
    )
    expect(groups.map(group => group.key)).to.deep.equal([
      'upcoming',
      '2026-03',
      '2026-02',
      '2025-12',
    ])
    expect(ids(groups[0])).to.deep.equal(['s1', 's0'])
  })

  it('lists setlists newest first within a group', () => {
    const [, march] = groupSetlistsByMonth(
      rows('2026-03-01', '2026-03-08', '2026-03-05', '2026-03-10'),
      today
    )
    expect(march.setlists.map(item => item.date)).to.deep.equal([
      '2026-03-08',
      '2026-03-05',
      '2026-03-01',
    ])
  })

  it('opens the upcoming group, this month and the one before, and no older month', () => {
    const groups = groupSetlistsByMonth(
      rows('2026-04-05', '2026-03-01', '2026-02-01', '2026-01-04'),
      today
    )
    expect(groups.map(group => group.expanded)).to.deep.equal([true, true, true, false])
  })

  it('counts January as the month before February, across the year', () => {
    const groups = groupSetlistsByMonth(
      rows('2026-01-04', '2025-12-21', '2025-11-30'),
      '2026-02-10'
    )
    expect(groups.map(group => group.expanded)).to.deep.equal([true, false, false])
    const dec = groupSetlistsByMonth(rows('2025-12-21', '2025-11-30'), '2026-01-10')
    expect(dec.map(group => group.expanded)).to.deep.equal([true, false])
  })

  it('names a month for people', () => {
    const [march] = groupSetlistsByMonth(rows('2026-03-01'), today)
    expect(march.heading).to.match(/2026/)
  })

  it('files a setlist with no usable date last', () => {
    const groups = groupSetlistsByMonth(rows('someday', '2026-03-01'), today)
    expect(groups.map(group => group.key)).to.deep.equal(['2026-03', 'unknown'])
    expect(groups[1].expanded).to.equal(false)
  })

  it('files a row with no date at all with the ones with no usable date', () => {
    const groups = groupSetlistsByMonth([{ id: 'x' }, ...rows('2026-03-01')], today)
    expect(groups.map(group => group.key)).to.deep.equal(['2026-03', 'unknown'])
    expect(ids(groups[1])).to.deep.equal(['x'])
  })

  it('has no groups for no setlists', () => {
    expect(groupSetlistsByMonth([], today)).to.deep.equal([])
  })
})

describe('setlistRow', () => {
  it('names each setlist’s leader, as merged', () => {
    const people = [
      { id: 'ann', name: 'Ann', emails: [], modifiedDate: 'then', mergedInto: 'anne' },
      { id: 'anne', name: 'Anne', emails: [], modifiedDate: 'then' },
    ]
    const led = { ...setlist('l', '2026-02-01'), leaderId: 'ann' }
    expect(setlistRow(led, people).leader).to.equal('Anne')
    expect(setlistRow(setlist('n', '2026-01-01'), people).leader).to.equal('')
  })

  it('gives the setlist its link, date and song count, and its place’s tag if it has one', () => {
    const item = setlistRow(setlist('a', '2025-03-02', ['x', 'y']), [], {
      name: 'Youth',
      colour: '#112233',
    })
    expect(item.url).to.equal('/setlist/a')
    expect(item.date).to.equal('2025-03-02')
    expect(item.songCount).to.equal(2)
    expect(item.space).to.equal('Youth')
    expect(item.spaceColour).to.equal('#112233')
    expect(item.displayName).to.be.a('string').and.not.equal('')
    expect(setlistRow(setlist('b', '2025-03-02')).space).to.equal(undefined)
  })

  it('counts no songs for a setlist without a song list', () => {
    // (an old or damaged record: the type says there is always a list)
    const noSongs = { ...setlist('e', '2026-02-01'), songs: undefined } as unknown as Setlist
    expect(setlistRow(noSongs).songCount).to.equal(0)
  })
})

describe('the home route', () => {
  it('opens the home view for the list of shared setlists', async () => {
    const element = await views.home.load({ name: 'home', shared: true })
    expect(element.localName).to.equal('home-view')
  })
})

describe('homeTabOrder', () => {
  const space = (id: string, createdDate: string, team?: boolean) =>
    ({
      id,
      name: id,
      createdDate,
      modifiedDate: createdDate,
      ...(team ? { team: { id, role: 'writer' } } : {}),
    }) as never

  it('puts the default first and the others as they were made', () => {
    const personal = space('p', '2026-01-01')
    const sunday = space('s', '2026-02-01', true)
    const youth = space('y', '2026-03-01', true)
    expect(
      homeTabOrder([youth, personal, sunday], 'y').map(each => (each as { id: string }).id)
    ).to.deep.equal(['y', 'p', 's'])
    // (with none chosen, the first Team is the default)
    expect(
      homeTabOrder([youth, personal, sunday]).map(each => (each as { id: string }).id)
    ).to.deep.equal(['s', 'p', 'y'])
    expect(homeTabOrder([])).to.deep.equal([])
  })
})
