import { expect } from '@open-wc/testing'
import { openDefaultSpace } from '../src/js/spaces/all-spaces.ts'
import '../src/components/app-modal.ts'
import '../src/components/open-songselect.ts'
import '../src/components/song-version-dialog.ts'
import { SongSelectEvent } from '../src/components/song-list.ts'
import type { SongRecord, SongWithContent } from '../src/js/data-types.ts'
import { ChordlessDB } from '../src/js/db.ts'
import { addChart, createSong, createVariant } from '../src/js/library/song-add.ts'
import { AddSongModal } from '../src/js/setlist/add-song-modal.ts'
import { deleteDatabase, settle, suppressConsoleLogs, waitUntil } from './test-helpers.ts'

const { describe, it, before, after, beforeEach, afterEach } = window

const stamp = crypto.randomUUID().slice(0, 8)
const chart = title => `{title: ${title}}\n{key: G}\n\n[G]Amazing [C]grace`

describe('AddSongModal', () => {
  let root
  let picked
  let modal
  let db

  const modalElement = () => root.querySelector('#add-song-modal')
  const results = () => root.querySelector('#add-song-results')
  const listed = () =>
    [...(results().querySelector('song-list')?.songs ?? [])].map(song => song.title)
  const songSelect = async () => {
    const link = root.querySelector('#add-song-songselect')
    await link.updateComplete
    const { href, target, textContent } = link.shadowRoot.querySelector('a')
    return { href, target, text: textContent.trim() }
  }
  const type = async text => {
    const input = root.querySelector('#add-song-search-input')
    input.value = text
    input.dispatchEvent(new Event('input'))
  }

  suppressConsoleLogs()

  beforeEach(async () => {
    db = await openDefaultSpace()
    root = document.createElement('div')
    root.innerHTML = `
      <app-modal id="add-song-modal" size="fullscreen">
        <div slot="header"><input id="add-song-search-input" type="text" /></div>
        <open-songselect id="add-song-songselect"></open-songselect>
        <div id="add-song-results"></div>
      </app-modal>
      <song-version-dialog id="add-song-version-dialog"></song-version-dialog>`
    document.body.append(root)
    picked = []
    modal = new AddSongModal({ root, getDb: () => db, onPick: song => picked.push(song) })
  })

  afterEach(() => root.remove())

  it('shows the library to choose from, in an open modal', async () => {
    await createSong(chart(`Beta ${stamp}`))
    await createSong(chart(`Alpha ${stamp}`))
    await modal.open()
    await modalElement().updateComplete
    expect(modalElement().hasAttribute('open')).to.equal(true)
    const mine = listed().filter(title => title.endsWith(stamp))
    expect(mine).to.deep.equal([`Alpha ${stamp}`, `Beta ${stamp}`])
  })

  it('narrows the list as you type, and shows it all again when cleared', async () => {
    await createSong(chart(`Findable ${stamp}`))
    await createSong(chart(`Other ${stamp}`))
    await modal.open()
    const all = listed().length

    await type(`findable ${stamp}`)
    expect(listed()).to.deep.equal([`Findable ${stamp}`])
    await type('')
    expect(listed()).to.have.length(all)
  })

  it('says so when nothing matches', async () => {
    await createSong(chart(`Something ${stamp}`))
    await modal.open()
    await type('zzzz-no-such-song')
    expect(listed()).to.deep.equal([])
  })

  it('looks for what is typed on SongSelect, from the start each time it opens', async () => {
    const itself = {
      href: 'https://songselect.ccli.com/',
      target: '_blank',
      text: 'Open SongSelect ↗',
    }
    await createSong(chart(`Late ${stamp}`))
    await modal.open()
    expect(await songSelect()).to.deep.equal(itself)

    await type('Living Hope ')
    expect(await songSelect()).to.deep.equal({
      href: 'https://songselect.ccli.com/search/results?search=Living%20Hope',
      target: '_blank',
      text: 'Find “Living Hope” on SongSelect ↗',
    })
    await type('7106807')
    expect((await songSelect()).href).to.equal('https://songselect.ccli.com/songs/7106807')

    modal.close()
    await settle()
    await modal.open()
    expect(await songSelect()).to.deep.equal(itself)
  })

  it('tells the owner which song was chosen', async () => {
    const song = await createSong(chart(`Pick me ${stamp}`))
    await modal.open()
    const list = results().querySelector('song-list')
    const chosen = list.songs.find(candidate => candidate.id === song.id)
    list.dispatchEvent(
      Object.assign(new Event('song-list:select', { bubbles: true, composed: true }), {
        song: chosen,
      })
    )
    expect(picked).to.have.length(1)
    expect(picked[0].id).to.equal(song.id)
  })

  it('asks which version of a song that has several, and adds that one', async () => {
    const title = `Several ${stamp}`
    const song = await createSong(chart(title))
    const acoustic = await createVariant(song.uuid, 'Acoustic', `${chart(title)}\n[D]More`)
    await modal.open()
    await type(title)
    expect(listed()).to.deep.equal([title])
    const list = results().querySelector('song-list')
    const choose = () =>
      list.dispatchEvent(new SongSelectEvent(list.songs[0], 0, new Event('click')))
    const dialog = root.querySelector('song-version-dialog')
    const isOpen = () => dialog._modal.value.hasAttribute('open')

    choose()
    await waitUntil(isOpen, 'it asks which')
    dialog._modal.value.close()
    await settle()
    expect(picked).to.deep.equal([])
    // (still open, and still searching)
    expect(modalElement().hasAttribute('open')).to.equal(true)
    await type('zzzz-no-such-song')
    expect(listed()).to.deep.equal([])

    choose()
    await waitUntil(isOpen, 'it asks again')
    dialog.shadowRoot.querySelector(`[data-uuid="${acoustic.uuid}"]`).click()
    await waitUntil(() => picked.length > 0, 'it is chosen')
    expect(picked.map(({ uuid, versions }) => [uuid, versions])).to.deep.equal([
      [acoustic.uuid, undefined],
    ])
  })

  it('closes when asked, and stops filtering', async () => {
    await createSong(chart(`Closing ${stamp}`))
    await modal.open()
    modal.close()
    await settle()
    await modalElement().updateComplete
    expect(modalElement().hasAttribute('open')).to.equal(false)

    // Typing now changes nothing
    const before = listed()
    await type('zzzz')
    expect(listed()).to.deep.equal(before)
  })

  it('starts with a clear search each time it opens', async () => {
    await createSong(chart(`Again ${stamp}`))
    await modal.open()
    await type('again')
    modal.close()
    await settle()
    await modal.open()
    expect(root.querySelector('#add-song-search-input').value).to.equal('')
  })

  it('opens, with a message, when the library is empty', async () => {
    const emptyDb = {
      dbName: 'org-empty',
      getAllSongs: async () => [],
      getAllSongIndex: async () => [],
      getAllSongUsage: async () => new Map(),
    } as unknown as ChordlessDB
    modal = new AddSongModal({
      root,
      getDb: () => emptyDb,
      onPick: () => {},
      getElsewhere: async () => [],
    })
    await modal.open()
    await modalElement().updateComplete
    expect(modalElement().hasAttribute('open')).to.equal(true)
    expect(results().querySelector('status-message').state).to.equal('empty')
    // (which is when a song is most likely to have to come from SongSelect)
    await type('Living Hope')
    expect((await songSelect()).text).to.contain('Living Hope')
  })

  it('opens, with an error, when the library cannot be loaded', async () => {
    const originalError = console.error
    console.error = () => undefined
    try {
      const brokenDb = {
        getAllSongs: async () => {
          throw new Error('no database')
        },
      } as unknown as ChordlessDB
      modal = new AddSongModal({ root, getDb: () => brokenDb, onPick: () => {} })
      await modal.open()
    } finally {
      console.error = originalError
    }
    await modalElement().updateComplete
    expect(modalElement().hasAttribute('open')).to.equal(true)
    expect(results().querySelector('status-message').state).to.equal('error')
  })

  it('does nothing when the page has no modal to open', async () => {
    root.innerHTML = ''
    await modal.open()
    expect(root.children).to.have.length(0)
  })

  it('does not mind the results going while the search is typed into', async () => {
    await createSong(chart(`Vanishing ${stamp}`))
    await modal.open()
    results().remove()
    await type('van')
  })

  describe('a song from another database', () => {
    const otherId = `other-${stamp}`
    let original: SongRecord
    before(async () => {
      const other = new ChordlessDB(otherId)
      await other.init()
      original = await addChart(other, chart(`Elsewhere ${stamp}`), {
        variantLabel: 'Original',
        importSource: 'test',
        makeDefault: 'first',
      })
      other.db?.close()
    })
    after(() => deleteDatabase(otherId))

    const elsewhere = (over: object = {}) =>
      ({
        uuid: original.uuid,
        id: `title-elsewhere-${stamp}`,
        title: `Elsewhere ${stamp}`,
        chordpro: chart(`Elsewhere ${stamp}`),
        variantOf: null,
        isDefault: true,
        source: { dbId: otherId, label: 'Other church' },
        ...over,
      }) as unknown as SongWithContent

    const choose = async (song: SongWithContent) => {
      modal = new AddSongModal({
        root,
        getDb: () => db,
        onPick: chosen => picked.push(chosen),
        getElsewhere: async () => [song],
      })
      await modal.open()
      const list = results().querySelector('song-list')
      const chosen = list.songs.find(candidate => candidate.id === song.id)
      list.dispatchEvent(
        Object.assign(new Event('song-list:select', { bubbles: true, composed: true }), {
          song: chosen,
        })
      )
      // (copying it is a few writes to the database)
      await waitUntil(
        () => picked.length > 0 || results().querySelector('status-message')?.state === 'error',
        'the song is chosen, or it says why not',
        { timeout: 5000 }
      )
    }

    it('is copied into the library first, and the copy is what is chosen', async () => {
      await choose(elsewhere())
      expect(picked).to.have.length(1)
      expect(picked[0].source).to.equal(undefined)
      expect(picked[0].title).to.equal(`Elsewhere ${stamp}`)
    })

    it('says so, and chooses nothing, when it cannot be copied', async () => {
      await choose(elsewhere({ uuid: 'gone' }))
      expect(picked).to.have.length(0)
      expect(results().querySelector('status-message').state).to.equal('error')
      expect(results().querySelector('status-message').message).to.equal("Couldn't add the song.")
    })
  })
})
