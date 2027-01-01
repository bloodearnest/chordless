/** Which version of a song to open or add (song-version-dialog.ts): what each says of itself, and what choosing or closing gives */
import { expect, fixture, html } from '@open-wc/testing'
import '../src/components/song-version-dialog.ts'
import {
  type SongVersionDialog,
  SongVersionEditEvent,
} from '../src/components/song-version-dialog.ts'
import type { SongWithContent } from '../src/js/data-types.ts'
import type { ChordlessDB } from '../src/js/db.ts'
import { findSongs } from '../src/js/library/song-choice.ts'
import { LEAD_SHEET_SOURCE } from '../src/js/library/song-source.ts'
import { makeSong } from './builders.ts'
import { must } from './must.ts'
import { A11Y, suppressConsoleLogs, waitUntil } from './test-helpers.ts'

const { describe, it } = window

suppressConsoleLogs()

describe('song-version-dialog', () => {
  const version = (uuid: string, over: Partial<SongWithContent> = {}) =>
    ({
      ...makeSong({
        uuid,
        id: 'ccli-1',
        title: 'Amazing',
        variantLabel: uuid,
        isDefault: false,
        importSource: '',
      }),
      key: 'G',
      ...over,
    }) as SongWithContent
  const SHEET = {
    importSource: LEAD_SHEET_SOURCE,
    variantLabel: 'SongSelect Leadsheet',
    isDefault: true,
    detection: { key: true, sections: [] },
  }
  const CHART = { importSource: 'songselect', variantLabel: 'Original', variantOf: 'sheet' }

  const MADE = '2026-10-03T12:00:00Z'

  /** The lead sheets on the device, by the versions that have one */
  const dbWith = (...uuids: string[]) =>
    ({
      getScore: async (uuid: string) => (uuids.includes(uuid) ? { uuid } : undefined),
    }) as unknown as ChordlessDB

  async function open(
    versions: SongWithContent[],
    {
      search = '',
      db = dbWith(),
      playing,
      edit,
    }: { search?: string; db?: ChordlessDB; playing?: string; edit?: 'me' | 'everyone' } = {}
  ) {
    const dialog = await fixture<SongVersionDialog>(
      html`<song-version-dialog></song-version-dialog>`
    )
    const song = must(findSongs(versions, search)[0])
    const chosen = dialog.choose(song, db, { ...(playing && { playing }), ...(edit && { edit }) })
    await waitUntil(() => modal(dialog).hasAttribute('open'), 'it opens')
    await dialog.updateComplete
    return { dialog, song, chosen }
  }
  const modal = (dialog: SongVersionDialog) => must(dialog._modal.value)
  const rows = (dialog: SongVersionDialog) => [
    ...(dialog.shadowRoot?.querySelectorAll<HTMLButtonElement>('.version') ?? []),
  ]
  const words = (element: Element | null | undefined) =>
    element?.textContent?.replace(/\s+/g, ' ').trim()

  it('offers to edit the song itself only where it may be, says if that is for everyone, and closes for it', async () => {
    const versions = [version('Only')]
    const button = (dialog: SongVersionDialog) =>
      dialog.shadowRoot?.querySelector<HTMLButtonElement>('button.edit')
    expect(button((await open(versions)).dialog)).to.equal(null)
    const mine = must(button((await open(versions, { edit: 'me' })).dialog))
    expect(mine.getAttribute('aria-label')).to.equal('Edit this song’s words and chords')
    expect(mine.classList.contains('for-everyone')).to.equal(false)

    const { dialog, chosen } = await open(versions, { edit: 'everyone' })
    const everyones = must(button(dialog))
    expect(everyones.getAttribute('aria-label')).to.contain('for everyone')
    expect(everyones.classList.contains('for-everyone')).to.equal(true)
    let asked = 0
    dialog.addEventListener(SongVersionEditEvent.type, () => asked++)
    everyones.click()
    expect(await chosen).to.equal(undefined)
    expect(asked).to.equal(1)
  })

  it('lists the versions, the default first and marked, then the last used, with what each offers, who added it and when it was used', async () => {
    const { dialog } = await open(
      [
        version('Never', { lastUsed: null, libraryHash: 'hash' }),
        version('Acoustic', { key: null, lastUsed: '2020-02-02', created: { at: MADE, by: 'Jo' } }),
        version('First', {
          isDefault: true,
          lastUsed: '2020-01-05',
          created: { at: MADE, by: null },
          arranger: 'W. H. Monk',
        }),
      ],
      { db: dbWith('First') }
    )
    expect(modal(dialog).heading).to.equal('Versions of Amazing')
    await waitUntil(() => words(rows(dialog)[0])?.includes('Notation'), 'it finds the lead sheet')
    const said = rows(dialog).map(words)
    const date = new Date(MADE).toLocaleDateString()
    expect(said.map(each => each?.replace(/\d+ years ago/, 'years ago'))).to.deep.equal([
      `First Default ChordPro Key G • Bar grid • Notation Arranged by W. H. Monk Added on ${date} Last used years ago`,
      `Acoustic ChordPro Added by Jo on ${date} Last used years ago`,
      'Never ChordPro Key G Not recorded who added it Not used yet',
    ])
    await expect(dialog).to.be.accessible(A11Y)
  })

  it('gives the version chosen, and closes', async () => {
    const other = version('Other')
    const { dialog, chosen } = await open([version('First', { isDefault: true }), other])
    must(rows(dialog)[1]).click()
    expect(await chosen).to.equal(other)
    expect(modal(dialog).hasAttribute('open')).to.equal(false)
  })

  it('gives nothing when it is closed, or asked of another song', async () => {
    const versions = [version('First', { isDefault: true }), version('Other')]
    const { dialog, song, chosen } = await open(versions)
    const again = dialog.choose(song, dbWith())
    expect(await chosen).to.equal(undefined)
    await dialog.updateComplete
    modal(dialog).close()
    expect(await again).to.equal(undefined)
  })

  it('does not close for a dialog inside it', async () => {
    const { dialog, chosen } = await open([version('A', { isDefault: true }), version('B')])
    const inner = document.createElement('app-modal')
    modal(dialog).append(inner)
    await inner.updateComplete
    inner.show()
    inner.close()
    must(rows(dialog)[0]).click()
    expect((await chosen)?.uuid).to.equal('A')
  })

  it('does not show a chart that says the same as its lead sheet, though the search found it', async () => {
    const { dialog } = await open(
      [
        version('sheet', SHEET),
        version('chart', { ...CHART, artist: 'Somebody' }),
        version('Acoustic', { importSource: 'editor' }),
      ],
      { search: 'somebody' }
    )
    expect(rows(dialog).map(row => row.dataset.uuid)).to.deep.equal(['sheet', 'Acoustic'])
    expect(dialog.shadowRoot?.querySelector('.found')).to.equal(null)
  })

  it('marks what the search found', async () => {
    const versions = [
      version('sheet', SHEET),
      version('chart', CHART),
      version('Acoustic', { importSource: 'editor' }),
    ]
    const { dialog } = await open(versions, { search: 'acoustic' })
    const found = rows(dialog).filter(row => row.querySelector('.found'))
    expect(found.map(row => row.dataset.uuid)).to.deep.equal(['Acoustic'])
  })

  it('says which one the setlist has now, and shows a chart that is not listed if it is that', async () => {
    const versions = [version('sheet', SHEET), version('chart', CHART)]
    const marked = (dialog: SongVersionDialog) =>
      rows(dialog).map(row => [row.dataset.uuid, words(row.querySelector('.playing')) ?? null])
    const { dialog } = await open(versions, { playing: 'sheet' })
    expect(marked(dialog)).to.deep.equal([['sheet', 'In this setlist']])
    const { dialog: behind } = await open(versions, { playing: 'chart' })
    expect(marked(behind)).to.deep.equal([
      ['sheet', null],
      ['chart', 'In this setlist'],
    ])
    await expect(behind).to.be.accessible(A11Y)
  })

  it('says when a version is not on the device, which cannot be chosen', async () => {
    const { dialog } = await open([
      version('First', { isDefault: true }),
      version('Gone', { missing: true }),
    ])
    const gone = must(rows(dialog)[1])
    expect(gone.disabled).to.equal(true)
    expect(words(gone)).to.equal('Gone ChordPro The chart is not on this device yet.')
  })

  it('links to the versions in the library, at the one playing, and closes when it is followed', async () => {
    const link = (dialog: SongVersionDialog) =>
      dialog.shadowRoot?.querySelector<HTMLAnchorElement>('.manage a')
    const versions = [
      version('Gone', { isDefault: true, missing: true }),
      version('A'),
      version('B'),
    ]
    const { dialog } = await open(versions)
    expect(link(dialog)?.getAttribute('href')).to.equal('/songs/A?versions')
    const { dialog: playing, chosen } = await open(versions, { playing: 'B' })
    const followed = must(link(playing))
    expect(followed.getAttribute('href')).to.equal('/songs/B?versions')
    // (no router here: the page must not go anywhere)
    playing.addEventListener('click', event => event.preventDefault())
    followed.click()
    expect(await chosen).to.equal(undefined)
  })

  it('has no such link for a song of another space, or with nothing on the device', async () => {
    const source = { dbId: 'other' } as SongWithContent['source']
    const { dialog } = await open([version('A', { source }), version('B', { source })])
    expect(dialog.shadowRoot?.querySelector('.manage')).to.equal(null)
    const { dialog: gone } = await open([version('A', { missing: true })])
    expect(gone.shadowRoot?.querySelector('.manage')).to.equal(null)
  })

  it('can be used when the lead sheets cannot be read', async () => {
    const db = {
      getScore: async () => {
        throw new Error('no database')
      },
    } as unknown as ChordlessDB
    const { dialog, chosen } = await open([version('A', { isDefault: true }), version('B')], { db })
    must(rows(dialog)[1]).click()
    expect((await chosen)?.uuid).to.equal('B')
  })

  it('has a song with nothing said of its versions as the one', async () => {
    const dialog = await fixture<SongVersionDialog>(
      html`<song-version-dialog></song-version-dialog>`
    )
    const song = version('Alone')
    const chosen = dialog.choose(song, dbWith())
    await waitUntil(() => rows(dialog).length === 1, 'it lists it')
    must(rows(dialog)[0]).click()
    expect(await chosen).to.equal(song)
  })
})
