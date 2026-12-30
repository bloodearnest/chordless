/** The dialog that asks before a song goes in a setlist that has it (song-twice-dialog.ts), and where a song is said to be */
import { expect, fixture, html } from '@open-wc/testing'
import type { SongTwiceDialog } from '../src/components/song-twice-dialog.ts'
import '../src/components/song-twice-dialog.ts'
import { songAlreadyIn } from '../src/js/setlist/setlist-entry.ts'
import { makeEntry, makeSetlist } from './builders.ts'
import { must } from './must.ts'
import { A11Y } from './test-helpers.ts'

const { describe, it } = window

describe('song-twice-dialog', () => {
  const ask = async (message = 'Alpha is there') => {
    const element = await fixture<SongTwiceDialog>(html`<song-twice-dialog></song-twice-dialog>`)
    const answer = element.ask(message)
    await element.updateComplete
    const root = must(element.shadowRoot)
    const press = (id: string) => must(root.querySelector<HTMLButtonElement>(`#${id}`)).click()
    return { element, answer, root, press }
  }

  it('says where the song is, and answers with what is chosen', async () => {
    const going = await ask()
    expect(must(going.root.querySelector('p')).textContent).to.equal('Alpha is there')
    await expect(going.element).to.be.accessible(A11Y)
    going.press('go')
    expect(await going.answer).to.equal('go')

    const adding = await ask()
    adding.press('again')
    expect(await adding.answer).to.equal('add')
  })

  it('has no answer where it is closed, whatever was chosen the time before, or asked again', async () => {
    const { element, answer, root, press } = await ask()
    press('go')
    await answer
    const closed = element.ask('Bravo is there')
    await element.updateComplete
    must(root.querySelector('app-modal')).close()
    expect(await closed).to.equal(undefined)

    const first = element.ask('Alpha is there')
    void element.ask('Bravo is there')
    expect(await first).to.equal(undefined)
  })
})

describe('songAlreadyIn', () => {
  const song = { id: 'alpha', title: 'Alpha' }
  const entry = (songId: string, key: string | null) => makeEntry({ songId, key })

  it('is the first place it is at, whichever version is there, with its key where it has one', () => {
    const setlist = makeSetlist({
      songs: [entry('bravo', 'C'), entry('alpha', 'D'), entry('alpha', 'E')],
    })
    const there = must(songAlreadyIn(setlist, song))
    expect([there.index, there.entry]).to.deep.equal([1, setlist.songs[1]])
    expect(there.message).to.equal('Alpha is in this setlist already: song 2, in D.')
    const bare = songAlreadyIn(makeSetlist({ songs: [entry('alpha', null)] }), song)
    expect(must(bare).message).to.equal('Alpha is in this setlist already: song 1.')
  })

  it('is nothing where it is not there', () => {
    expect(songAlreadyIn(makeSetlist({ songs: [entry('bravo', 'C')] }), song)).to.equal(undefined)
  })
})
