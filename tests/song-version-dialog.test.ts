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
      ...makeSong({ uuid, id: 'ccli-1', title: 'Amazing', variantLabel: uuid, isDefault: false }),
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

  /** The lead sheets on the device, by the versions that have one */
  const dbWith = (...uuids: string[]) =>
    ({
      getScore: async (uuid: string) => (uuids.includes(uuid) ? { uuid } : undefined),
    }) as unknown as ChordlessDB

  async function open(versions: SongWithContent[], { search = '', db = dbWith() } = {}) {
    const dialog = await fixture<SongVersionDialog>(
      html`<song-version-dialog></song-version-dialog>`
    )
    const song = must(findSongs(versions, search)[0])
    const chosen = dialog.choose(song, db)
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

  it('lists the versions, the default first and marked, with what each offers and when it was played', async () => {
    const { dialog } = await open(
      [
        version('Capo 3', { key: null, playedInOtherVersion: true }),
        version('First', {
          isDefault: true,
          lastUsageInfo: { date: '2020-01-05', leader: 'Ann', key: 'A' },
        }),
        version('Never'),
      ],
      { db: dbWith('First') }
    )
    expect(modal(dialog).heading).to.equal('Versions of Amazing')
    await waitUntil(() => words(rows(dialog)[0])?.includes('Notation'), 'it finds the lead sheet')
    const said = rows(dialog).map(words)
    expect(said[0]).to.match(
      /^First Default Key G • ChordPro • Bar grid • Notation • Last played \d+ years ago$/
    )
    expect(said.slice(1)).to.deep.equal([
      'Capo 3 ChordPro • Not played in this version',
      'Never Key G • ChordPro',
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
      version('Capo 3', { importSource: 'editor' }),
    ])
    expect(rows(dialog).map(row => row.dataset.uuid)).to.deep.equal(['sheet', 'Capo 3'])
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
      version('Capo 3', { importSource: 'editor' }),
    ]
    const marked = (dialog: SongVersionDialog) =>
      rows(dialog)
        .filter(row => row.querySelector('.found'))
        .map(row => row.dataset.uuid)
    const { dialog } = await open(versions, { search: 'capo' })
    expect(marked(dialog)).to.deep.equal(['Capo 3'])
    expect(rows(dialog)).to.have.length(2)
    const { dialog: behind } = await open(versions, { search: 'somebody' })
    expect(marked(behind)).to.deep.equal(['chart'])
    expect(rows(behind)).to.have.length(3)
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
