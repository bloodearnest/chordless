/** The row of a setlist (setlist-row.ts): a new one for each setlist shown, and a song that is moved goes with all that is drawn of it */
import { expect, fixture, html } from '@open-wc/testing'
import type { OverviewShown, SetlistRow } from '../src/components/setlist-row.ts'
import '../src/components/setlist-row.ts'
import type { StatusMessage } from '../src/components/status-message.ts'
import { must } from './must.ts'

const { describe, it } = window

const OVERVIEW: OverviewShown = {
  songs: [],
  note: '',
  subheader: 'Ann',
  editMode: false,
  controls: true,
  spaceId: 'space',
  showTuning: false,
  tuning: null,
  deviceTuning: 0,
  showPitch: false,
  pitch: null,
  devicePitch: 'concert',
}

describe('setlist-row', () => {
  const open = async (songs = 4) => {
    const row = await fixture<SetlistRow>(html`<setlist-row></setlist-row>`)
    const loading = row.textContent
    row.show(OVERVIEW, songs)
    const places = () => [...row.querySelectorAll('setlist-song')]
    return { row, loading, places, overview: () => row.querySelector('setlist-overview') }
  }

  it('says that it is loading, then has the overview and a place for each song, at once', async () => {
    const { row, loading, places, overview } = await open()
    expect(loading).to.contain('Loading')
    // (each is a child of the row: it is what is swiped to, and what the layout is checked by)
    expect([...row.children].map(({ id }) => id)).to.deep.equal([
      'overview',
      ...['song-0', 'song-1', 'song-2', 'song-3'],
    ])
    expect(places().every(place => place.classList.contains('section'))).to.equal(true)
    expect(overview()?.subheader).to.equal('Ann')
  })

  it('takes a song to another place, and no other element out of the page', async () => {
    for (const [from, to] of [
      [0, 3],
      [3, 0],
      [1, 2],
      [2, 1],
      [0, 2],
    ] as const) {
      const { row, places, overview } = await open()
      const before = places()
      const [first, wanted] = [overview(), [...before]]
      wanted.splice(to, 0, ...wanted.splice(from, 1))
      // (one that is taken out loses how far it was scrolled)
      const taken = new Set<Node>()
      const watch = new MutationObserver(() => {})
      watch.observe(row, { childList: true })
      row.move(from, to)
      for (const { removedNodes } of watch.takeRecords())
        for (const node of removedNodes) if (node instanceof HTMLElement) taken.add(node)
      watch.disconnect()
      expect(
        places().map(place => wanted.indexOf(place)),
        `${from} to ${to}`
      ).to.deep.equal([...[0, 1, 2, 3]])
      expect(places().map(({ id }) => id)).to.deep.equal(['song-0', 'song-1', 'song-2', 'song-3'])
      expect(taken.size, `${from} to ${to}`).to.equal(1)
      expect(overview() === first).to.equal(true)
    }
  })

  it('shows another setlist with new places and a new overview, and what changes in the one shown in the same', async () => {
    const { row, places, overview } = await open()
    const [first, before] = [overview(), places()]
    row.showOverview({ ...OVERVIEW, note: 'Bring a coat' })
    expect([overview() === first, first?.note]).to.deep.equal([true, 'Bring a coat'])
    expect(places().every((place, index) => place === before[index])).to.equal(true)

    // (nothing is gone through for what it shows already)
    let draws = 0
    const render = row.render.bind(row)
    row.render = () => {
      draws++
      return render()
    }
    row.showOverview({ ...OVERVIEW, note: 'Bring a coat' })
    expect(draws).to.equal(0)
    row.showOverview({ ...OVERVIEW, note: '' })
    expect(draws).to.equal(1)

    row.show(OVERVIEW, 2)
    expect(overview() === first).to.equal(false)
    expect(places().some(place => before.includes(place))).to.equal(false)
    expect(places()).to.have.length(2)
  })

  it('says what went wrong in place of the setlist, until there is one to show', async () => {
    const { row, places } = await open()
    row.fail('It is gone')
    expect(must(row.querySelector<StatusMessage>('status-message')).message).to.equal('It is gone')
    expect(places()).to.have.length(0)
    row.show(OVERVIEW, 1)
    expect([places().length, row.querySelector('status-message')]).to.deep.equal([1, null])
  })
})
