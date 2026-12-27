import { expect, fixture, html } from '@open-wc/testing'
import {
  OverviewAddSongEvent,
  OverviewNoteEvent,
  OverviewSongClickEvent,
  OverviewSongDeleteEvent,
  OverviewSongKeyChangeEvent,
  type SetlistOverview,
} from '../src/components/setlist-overview.ts'
import {
  SongCardClickEvent,
  SongCardDeleteEvent,
  SongCardKeyChangeEvent,
  type SongCardSong,
} from '../src/components/song-card.ts'
import '../src/components/setlist-overview.ts'

const { describe, it } = window

const songs: SongCardSong[] = [
  { title: 'First', metadata: { key: 'G' } },
  { title: 'Second', metadata: { key: 'D' } },
]

describe('setlist-overview', () => {
  async function show(editMode = false) {
    const overview = await fixture<SetlistOverview>(html`<setlist-overview></setlist-overview>`)
    overview.songs = songs
    overview.editMode = editMode
    await overview.updateComplete
    return overview
  }

  const cardAt = (overview: SetlistOverview, index: number) =>
    overview.querySelectorAll('song-card')[index]

  it('has no songs to start with, and an Add Song button', async () => {
    const overview = await fixture<SetlistOverview>(html`<setlist-overview></setlist-overview>`)
    expect(overview.querySelectorAll('song-card')).to.have.length(0)
    expect(overview.querySelector<HTMLElement>('.add-song-button')?.hidden).to.equal(false)
  })

  it('shows a card for each song, and the Add Song button whether or not it is in edit mode', async () => {
    const overview = await show(true)
    expect(overview.querySelectorAll('song-card')).to.have.length(2)
    expect(overview.querySelector<HTMLElement>('.add-song-button')?.hidden).to.equal(false)
    overview.editMode = false
    await overview.updateComplete
    expect(overview.querySelector<HTMLElement>('.add-song-button')?.checkVisibility()).to.equal(
      true
    )
  })

  it('shows the note on the setlist as typed, and offers to write it only in edit mode to who controls the setlist', async () => {
    const overview = await show()
    const button = () => overview.querySelector<HTMLButtonElement>('.overview-note-button')
    expect(overview.querySelector('.overview-note')).to.equal(null)
    expect(button()).to.equal(null)

    overview.note = 'Practice at 9.\nKeep it <b>simple</b>'
    await overview.updateComplete
    expect(overview.querySelector('.overview-note')?.textContent).to.equal(
      'Practice at 9.\nKeep it <b>simple</b>'
    )
    expect(button()).to.equal(null)

    overview.editMode = true
    await overview.updateComplete
    expect(button()?.textContent?.trim()).to.equal('Change the note')
    let asked = 0
    overview.addEventListener(OverviewNoteEvent.type, () => asked++)
    button()?.click()
    expect(asked).to.equal(1)

    overview.note = ''
    await overview.updateComplete
    expect(button()?.textContent?.trim()).to.equal('Add a note')
    overview.controls = false
    await overview.updateComplete
    expect(button()).to.equal(null)
  })

  it('has no editors or delete buttons for someone who does not control the setlist, except on the songs they added', async () => {
    const overview = await show(true)
    overview.controls = false
    overview.songs = [
      songs[0],
      { ...songs[1], _setlistEntry: { songUuid: 'u', local: true } } as SongCardSong,
    ]
    await overview.updateComplete
    const [shared, mine] = Array.from(overview.querySelectorAll('song-card'))
    await Promise.all([shared.updateComplete, mine.updateComplete])
    expect(shared.editMode).to.equal(false)
    expect(shared.local).to.equal(false)
    expect(mine.editMode).to.equal(true)
    expect(mine.local).to.equal(true)
    expect(mine.shadowRoot?.querySelector('.local-mark')?.textContent).to.equal('Just me')
    overview.controls = true
    await overview.updateComplete
    expect(shared.editMode).to.equal(true)
  })

  it('says which song was clicked, deleted or given another key, by its place', async () => {
    const overview = await show(true)
    const seen: string[] = []
    overview.addEventListener(OverviewSongClickEvent.type, event =>
      seen.push(`click ${(event as OverviewSongClickEvent).index}`)
    )
    overview.addEventListener(OverviewSongDeleteEvent.type, event =>
      seen.push(`delete ${(event as OverviewSongDeleteEvent).index}`)
    )
    overview.addEventListener(OverviewSongKeyChangeEvent.type, event => {
      const { index, key } = event as OverviewSongKeyChangeEvent
      seen.push(`key ${index} ${key}`)
    })
    cardAt(overview, 1).dispatchEvent(new SongCardClickEvent(songs[1]))
    cardAt(overview, 0).dispatchEvent(new SongCardDeleteEvent(songs[0]))
    cardAt(overview, 1).dispatchEvent(new SongCardKeyChangeEvent('E'))
    expect(seen).to.deep.equal(['click 1', 'delete 0', 'key 1 E'])
  })

  describe('the line above the songs', () => {
    const line = (overview: SetlistOverview) =>
      overview.querySelector('.overview-subheader')?.textContent
    const say = async (overview: SetlistOverview, set: Partial<SetlistOverview>) => {
      Object.assign(overview, set)
      await overview.updateComplete
      return line(overview)
    }

    it('is there only when there is something to say', async () => {
      const overview = await show()
      expect(line(overview)).to.equal(undefined)
      expect(await say(overview, { subheader: 'Ann · Event' })).to.equal('Ann · Event')
    })

    it('has a tuning that is not standard, the setlist’s own or the device’s, where the controls are on', async () => {
      const overview = await show()
      expect(await say(overview, { deviceTuning: 1 })).to.equal(undefined)
      expect(await say(overview, { showTuning: true })).to.equal('Tuning: E♭ standard (-1)')
      // (a setlist standard in itself, over a device that is not: nothing to say)
      expect(await say(overview, { tuning: 0 })).to.equal(undefined)
      expect(await say(overview, { tuning: 2, subheader: 'Ann' })).to.equal(
        'Ann · Tuning: D standard (-2)'
      )
    })

    it('has an instrument pitch that is not concert, the setlist’s own or the device’s, where the controls are on', async () => {
      const overview = await show()
      expect(await say(overview, { devicePitch: 'eb' })).to.equal(undefined)
      expect(await say(overview, { showPitch: true })).to.equal('Instrument: E♭')
      expect(await say(overview, { pitch: 'concert' })).to.equal(undefined)
      expect(await say(overview, { pitch: 'bb' })).to.equal('Instrument: B♭')
    })

    it('leaves the tuning and pitch to the bar under the header in edit mode', async () => {
      const overview = await show()
      const set = { subheader: 'Ann', showTuning: true, tuning: 1, showPitch: true, pitch: 'bb' }
      expect(await say(overview, set as Partial<SetlistOverview>)).to.equal(
        'Ann · Tuning: E♭ standard (-1) · Instrument: B♭'
      )
      expect(await say(overview, { editMode: true })).to.equal('Ann')
    })
  })

  it('says when Add Song is pressed', async () => {
    const overview = await show(true)
    let added = 0
    overview.addEventListener(OverviewAddSongEvent.type, () => added++)
    overview.querySelector<HTMLButtonElement>('.add-song-button')?.click()
    expect(added).to.equal(1)
  })
})
