/** Which version of a song to open or add (song-version-dialog.ts): what each says of itself, and what choosing or closing gives */
import { expect, fixture, html } from '@open-wc/testing'
import '../src/components/song-version-dialog.ts'
import type { SongVersionDialog } from '../src/components/song-version-dialog.ts'
import type { SongWithContent } from '../src/js/data-types.ts'
import type { ChordlessDB } from '../src/js/db.ts'
import { LEAD_SHEET_SOURCE } from '../src/js/derived-rows.ts'
import { findSongs } from '../src/js/song-choice.ts'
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
    }: { search?: string; db?: ChordlessDB; playing?: string } = {}
  ) {
    const dialog = await fixture<SongVersionDialog>(
      html`<song-version-dialog></song-version-dialog>`
    )
    const song = must(findSongs(versions, search)[0])
    const chosen = dialog.choose(song, db, playing ? { playing } : {})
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

  it('lists the versions, the default first and marked, then the last used, with what each offers, who added it and when it was used', async () => {
    const { dialog } = await open(
      [
        version('Never', { lastUsed: null, libraryHash: 'hash' }),
        version('Acoustic', { key: null, lastUsed: '2020-02-02', created: { at: MADE, by: 'Jo' } }),
        version('First', {
          isDefault: true,
          lastUsed: '2020-01-05',
          created: { at: MADE, by: null },
        }),
      ],
      { db: dbWith('First') }
    )
    expect(modal(dialog).heading).to.equal('Versions of Amazing')
    await waitUntil(() => words(rows(dialog)[0])?.includes('Notation'), 'it finds the lead sheet')
    const said = rows(dialog).map(words)
    const date = new Date(MADE).toLocaleDateString()
    expect(said.map(each => each?.replace(/\d+ years ago/, 'years ago'))).to.deep.equal([
      `First Default Key G • ChordPro • Bar grid • Notation Added on ${date} Last used years ago`,
      `Acoustic ChordPro Added by Jo on ${date} Last used years ago`,
      'Never Key G • ChordPro Not recorded who added it Not used yet',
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

  it('has a chart that says the same as its lead sheet behind a button', async () => {
    const { dialog, chosen } = await open([
      version('sheet', SHEET),
      version('chart', CHART),
      version('Acoustic', { importSource: 'editor' }),
    ])
    expect(rows(dialog).map(row => row.dataset.uuid)).to.deep.equal(['sheet', 'Acoustic'])
    const show = must(dialog.shadowRoot?.querySelector<HTMLButtonElement>('.show-behind'))
    expect(words(show)).to.equal('Show SongSelect ChordPro')
    show.click()
    await dialog.updateComplete
    expect(dialog.shadowRoot?.querySelector('.show-behind')).to.equal(null)
    expect(words(rows(dialog)[2])).to.contain('SongSelect ChordPro')
    must(rows(dialog)[2]).click()
    expect((await chosen)?.uuid).to.equal('chart')
  })

  it('marks what the search found, and shows it if it was behind', async () => {
    const versions = [
      version('sheet', SHEET),
      version('chart', { ...CHART, artist: 'Somebody' }),
      version('Acoustic', { importSource: 'editor' }),
    ]
    const marked = (dialog: SongVersionDialog) =>
      rows(dialog)
        .filter(row => row.querySelector('.found'))
        .map(row => row.dataset.uuid)
    const { dialog } = await open(versions, { search: 'acoustic' })
    expect(marked(dialog)).to.deep.equal(['Acoustic'])
    expect(rows(dialog)).to.have.length(2)
    const { dialog: behind } = await open(versions, { search: 'somebody' })
    expect(marked(behind)).to.deep.equal(['chart'])
    expect(rows(behind)).to.have.length(3)
  })

  it('says which one the setlist has now, and shows it if it was behind', async () => {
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
    expect(words(gone)).to.equal('Gone The chart is not on this device yet.')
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
