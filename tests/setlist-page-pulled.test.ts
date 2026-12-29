/**
 * The setlist page when a sync saves its setlist while it is showing it: it follows the new
 * version, on the song being viewed, and says what changed (docs/SYNC_ARCHITECTURE.md).
 */
import { expect } from '@open-wc/testing'
import type { SongDisplay } from '../src/components/song-display.ts'
import { announceDataChange, type DataChange, DataChangeEvent } from '../src/js/data-changes.ts'
import { loadSetlistLocalState } from '../src/js/setlist/local-state.ts'
import { makeEntry } from './builders.ts'
import { must, useSetlistPage } from './setlist-page-harness.ts'
import { clearToasts, shownToast, waitUntil } from './test-helpers.ts'

const { describe, it, afterEach } = window

describe('the setlist page: a sync saves its setlist', () => {
  const rig = useSetlistPage()
  afterEach(() => clearToasts())

  /** The setlist as saved now, with its songs replaced by those (in order) */
  async function savedWith(id: string, songs: { id: string; uuid: string }[]) {
    const setlist = must(await rig.db.getSetlist(id))
    setlist.songs = songs.map((song, order) =>
      makeEntry({ order, songId: song.id, songUuid: song.uuid, key: 'G', tempo: 90 })
    )
    await rig.db.saveSetlist(setlist)
    return setlist
  }

  /** Where the page moved to when it followed a sync (the first move: its section observer moves it on in a test, as nothing is laid out) */
  let movedTo: number | undefined

  /** Tell the page, and give it time to show the new version */
  async function pulled(ids: string[] | null, fields: Partial<DataChange> = {}) {
    movedTo = undefined
    const navigateTo = rig.page.navigateTo.bind(rig.page)
    rig.page.navigateTo = (index, options) => {
      movedTo ??= index
      return navigateTo(index, options)
    }
    // (the page applies the change, or ignores it: wait for the one it applies, however long)
    let applying: Promise<void> | undefined
    const apply = rig.page.applyChangedSetlist.bind(rig.page)
    rig.page.applyChangedSetlist = () => {
      applying = apply()
      return applying
    }
    window.dispatchEvent(
      new DataChangeEvent({
        spaceId: rig.db.spaceId,
        kind: 'setlist',
        ids,
        origin: 'sync',
        remote: false,
        ...fields,
      })
    )
    await applying
    rig.page.applyChangedSetlist = apply
    await rig.flush()
  }

  const song = (index: number) => rig.songs[index]

  it('shows nothing when only what sync keeps of the setlist changed (its version), and carries it', async () => {
    const setlist = await rig.open(2)
    const shown = rig.page.songs
    const latest = must(await rig.db.getSetlist(setlist.id))
    await rig.db.saveSetlist({ ...latest, version: 7 })

    await pulled([setlist.id])

    expect(rig.page.songs).to.equal(shown)
    expect(must(rig.page.currentSetlist).version).to.equal(7)
    expect(shownToast()).to.equal(null)
  })

  it('redraws just the transposed chart, keeping the other chart and the current position', async () => {
    const setlist = await rig.open(2, {}, { songIndex: 1 })
    const chart = (index: number) => must(rig.$<SongDisplay>(`#song-${index} song-display`)).parsed
    const [first, second] = [chart(0), chart(1)]
    const latest = must(await rig.db.getSetlist(setlist.id))
    latest.songs[1].key = 'A'
    await rig.db.saveSetlist(latest)

    await pulled([setlist.id], { origin: 'local', remote: true })

    expect(chart(0) === first).to.equal(true)
    expect(chart(1) === second).to.equal(false)
    expect(chart(1)?.metadata.key).to.equal('A')
    expect(rig.page.currentSongIndex).to.equal(1)
    expect(movedTo).to.equal(undefined)
    expect(rig.page.songs[1].currentKey).to.equal('A')
    expect(rig.page.songs[1]._setlistEntry).to.equal(must(rig.page.currentSetlist).songs[1])
    expect(shownToast()).not.to.equal(null)
  })

  it('stays on the second of a song that is in the setlist twice, though songs are added before it', async () => {
    const [a, b, c] = [must(song(0)), must(song(1)), must(song(2))]
    const twice = [a, b, a].map((each, order) =>
      makeEntry({ order, songId: each.id, songUuid: each.uuid, key: 'G', tempo: 90 })
    )
    const setlist = await rig.open(0, { songs: twice }, { songIndex: 2 })
    await savedWith(setlist.id, [a, c, b, a])
    await pulled([setlist.id])
    expect(movedTo).to.equal(3)

    // (and where what is taken is only what this person keeps for it. The page's observer, which has nothing laid out to go by, is stopped)
    rig.page.sectionObserver?.disconnect()
    rig.page.currentSongIndex = 3
    const moves: number[] = []
    rig.page.navigateTo = async index => {
      moves.push(index)
    }
    await rig.page.showTakenState(setlist.id)
    expect(moves).to.deep.equal([3])
  })

  it('follows multiple keys on the overview, including a chart not yet drawn', async () => {
    const setlist = await rig.open(4, {}, { windowed: true })
    const latest = must(await rig.db.getSetlist(setlist.id))
    latest.songs[0].key = 'A'
    latest.songs[3].key = 'D'
    await rig.db.saveSetlist(latest)
    await pulled([setlist.id])
    expect(movedTo).to.equal(undefined)
    expect(rig.page.songs[0].currentKey).to.equal('A')
    expect(rig.page.songs[3].currentKey).to.equal('D')
    expect(rig.page._songDrawn(3)).to.equal(false)
    await rig.page._drawSong(3)
    expect(rig.page.songs[3].parsed.metadata.key).to.equal('D')
  })

  it('does not announce a key change after leaving during a redraw', async () => {
    const setlist = await rig.open(2)
    const latest = must(await rig.db.getSetlist(setlist.id))
    latest.songs[0].key = 'A'
    await rig.db.saveSetlist(latest)
    rig.page.reRenderSong = async () => rig.page.dispose()
    await pulled([setlist.id])
    expect(shownToast()).to.equal(null)
  })

  it('reloads other changes that arrive with a new key', async () => {
    const setlist = await rig.open(2)
    const latest = must(await rig.db.getSetlist(setlist.id))
    latest.songs[0].key = 'A'
    latest.songs[1].tempo = 112
    await rig.db.saveSetlist(latest)
    await pulled([setlist.id])
    expect(rig.page.songs[0].currentKey).to.equal('A')
    expect(rig.page.songs[1].currentBPM).to.equal(112)
  })

  it('shows a song added elsewhere, stays on the song being viewed, and says what came in', async () => {
    const setlist = await rig.open(3, {}, { songIndex: 1 })

    await savedWith(setlist.id, [song(3), song(0), song(1), song(2)])
    await pulled([setlist.id])

    expect(rig.page.songs).to.have.length(4)
    expect(movedTo).to.equal(2)
    expect(rig.page.songs[2].title).to.equal('Bravo')
    expect(rig.visited.some(visit => visit.replace && visit.url.includes('/song/2'))).to.equal(true)
    expect(shownToast()?.message).to.contain('+ Delta')
  })

  it('keeps what this device set for a song with the song when the setlist is reordered elsewhere', async () => {
    const setlist = await rig.open(3, {}, { songIndex: 1 })
    const hidden = { hideMode: 'chords' as const, isCollapsed: false, isHidden: false }
    rig.page.sections.states = { 1: { 0: hidden }, 2: { 0: hidden } }

    // Bravo (1) is now last, and Charlie (2) is gone
    await savedWith(setlist.id, [song(3), song(0), song(1)])
    await pulled([setlist.id])

    expect(
      loadSetlistLocalState(setlist.id, must(rig.page.currentSetlist).songs).sectionState
    ).to.deep.equal({ 2: { 0: hidden } })
    expect(rig.page.sections.states).to.deep.equal({ 2: { 0: hidden } })
  })

  it('keeps the songs shown as their lead sheets so when the setlist is changed elsewhere, and no other', async () => {
    const setlist = await rig.open(3)
    // (the songs here have no lead sheet, which drawing one would find, and take it out of the set)
    rig.page.applyMelodyMode = async () => {}
    rig.page._melodyOn = new Set([0, 1])

    // Alpha (0) is now last, and Bravo (1) is gone
    await savedWith(setlist.id, [song(3), song(2), song(0)])
    await pulled([setlist.id])
    expect([...rig.page._melodyOn]).to.deep.equal([2])

    await savedWith(setlist.id, [])
    await pulled([setlist.id])
    expect(rig.page._melodyOn.size).to.equal(0)
  })

  it('goes to the overview when the song being viewed is no longer in the setlist', async () => {
    const setlist = await rig.open(3, {}, { songIndex: 1 })

    await savedWith(setlist.id, [song(0), song(2)])
    await pulled([setlist.id])

    expect(rig.page.songs).to.have.length(2)
    expect(movedTo).to.equal(-1)
    expect(shownToast()?.message).to.contain('− Bravo')
  })

  it('stays on the overview when that is where it was', async () => {
    const setlist = await rig.open(2)
    await savedWith(setlist.id, [song(0), song(1), song(2)])
    await pulled([setlist.id])

    expect(rig.page.songs).to.have.length(3)
    expect(movedTo).to.equal(-1)
  })

  it('works on the new version from then on, so a later save does not undo it', async () => {
    const setlist = await rig.open(2)
    await savedWith(setlist.id, [song(0), song(1), song(2)])
    await pulled([setlist.id])

    expect(must(rig.page.currentSetlist).songs).to.have.length(3)
  })

  it('says only that it was updated when nothing it can describe changed', async () => {
    const setlist = await rig.open(2)
    const latest = must(await rig.db.getSetlist(setlist.id))
    // (who made it is not described; annotations are: see setlist-diff.node.test.ts)
    await rig.db.saveSetlist({ ...latest, createdBy: 'someone@example.com' })

    await pulled([setlist.id])

    expect(shownToast()?.message).to.match(/was updated$/)
  })

  it('follows another tab’s edit as it follows a sync’s, but not the page’s own save, nor another space’s', async () => {
    const setlist = await rig.open(2)
    const shown = rig.page.songs
    await savedWith(setlist.id, [song(0), song(1), song(2)])

    await pulled([setlist.id], { origin: 'local' })
    expect(rig.page.songs).to.equal(shown)
    await pulled([setlist.id], { spaceId: 'another-space' })
    expect(rig.page.songs).to.equal(shown)

    await pulled([setlist.id], { origin: 'local', remote: true })
    expect(rig.page.songs).to.have.length(3)
  })

  it('follows a change of all the setlists, as a reset from Drive makes', async () => {
    const setlist = await rig.open(2)
    await savedWith(setlist.id, [song(0), song(1), song(2)])
    await pulled([])
    expect(rig.page.songs).to.have.length(2)
    await pulled(null)
    expect(rig.page.songs).to.have.length(3)
  })

  it('ignores a sync of other setlists', async () => {
    const setlist = await rig.open(2)
    const shown = rig.page.songs
    await savedWith(setlist.id, [song(0), song(1), song(2)])

    await pulled(['another-setlist'])

    expect(rig.page.songs).to.equal(shown)
  })

  it('does nothing when the setlist is gone, or the page has been left', async () => {
    const setlist = await rig.open(2)
    const shown = rig.page.songs
    await rig.db.deleteSetlist(setlist.id)
    await pulled([setlist.id])
    expect(rig.page.songs).to.equal(shown)

    const other = await rig.open(2)
    await savedWith(other.id, [song(0), song(1), song(2)])
    const left = rig.page.songs
    rig.page.dispose()
    await pulled([other.id])
    expect(rig.page.songs).to.equal(left)
  })

  it('does nothing before it has shown a setlist, and does not move on when it was left while showing the new one', async () => {
    const { SetlistPage } = await import('../src/js/setlist/setlist-page.ts')
    const bare = new SetlistPage({ root: rig.root, setlistId: 'none', db: rig.db })
    await bare.applyChangedSetlist()
    expect(bare.currentSetlist).to.equal(undefined)

    const setlist = await rig.open(2)
    await savedWith(setlist.id, [song(0), song(1), song(2)])
    rig.page.renderSetlist = async () => {
      rig.page.dispose()
    }
    await pulled([setlist.id])
    expect(movedTo).to.equal(undefined)
  })

  it('hears of a sync through the announcement the sync makes', async () => {
    const setlist = await rig.open(2)
    await savedWith(setlist.id, [song(0), song(1), song(2)])

    announceDataChange({
      spaceId: rig.db.spaceId,
      kind: 'setlist',
      ids: [setlist.id],
      origin: 'sync',
    })
    // (however long showing it again takes: it asks for the pads, and so for the sign-in)
    await waitUntil(() => rig.page.songs.length === 3, 'the setlist to be shown again')
    await rig.flush()

    expect(rig.page.songs).to.have.length(3)
  })
})
