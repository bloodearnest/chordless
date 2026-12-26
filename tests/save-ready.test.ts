/** Saving all the waiting songs that need no looking at (src/js/save-ready.ts), from the list (import-queue.ts), into a real library */
import { expect, fixture, html } from '@open-wc/testing'
import type { ImportQueue } from '../src/components/import-queue.ts'
import '../src/components/import-queue.ts'
import { type ChordlessDB, openSpace } from '../src/js/db.ts'
import { getDefaultSpaceId, setDefaultSpaceId } from '../src/js/default-space.ts'
import { writeMusicXml } from '../src/js/score-musicxml.ts'
import type { songImports, WaitingImport } from '../src/js/song-imports.ts'
import { createSong } from '../src/js/song-utils.ts'
import { createSpace, deleteSpace } from '../src/js/space.ts'
import { installFakeAuthWorker } from './fake-auth-worker.ts'
import { must } from './must.ts'
import { bar, melodyOf, note } from './score-build.ts'
import { clearToasts, shownToast, suppressConsoleLogs, waitUntil } from './test-helpers.ts'
import { chartText, own, waiting } from './waiting-songs.ts'

const { describe, it, beforeEach, afterEach } = window

suppressConsoleLogs()

const numbered = (whole: WaitingImport, id: number): WaitingImport => ({
  ...whole,
  import: { ...whole.import, id: `01SONG${id}` },
})

describe('saving all the waiting songs', () => {
  let before: string | null
  let spaces: string[]
  let db: ChordlessDB

  beforeEach(async () => {
    before = getDefaultSpaceId()
    const space = await createSpace(`All ${crypto.randomUUID().slice(0, 8)}`)
    spaces = [space.id]
    setDefaultSpaceId(space.id)
    db = await openSpace(space.id)
  })

  afterEach(async () => {
    for (const id of spaces) await deleteSpace(id)
    setDefaultSpaceId(before)
    await clearToasts()
  })

  async function list(songs: WaitingImport[]) {
    const left = new Map(songs.map(song => [song.import.id, song]))
    const sent: number[] = []
    const element = document.createElement('import-queue') as ImportQueue
    element.signedIn = async () => true
    element.api = {
      list: async () => [...left.values()].map(song => song.import),
      get: async id => must(left.get(id)),
      remove: async id => {
        left.delete(id)
      },
    } as typeof songImports
    element.keep = async (_space, pdfs) => {
      sent.push(pdfs.size)
    }
    await fixture(html`<div>${element}</div>`)
    await waitUntil(() => element._songs)
    await element.updateComplete
    const root = must(element.shadowRoot)
    return {
      element,
      left,
      sent,
      $: (selector: string) => root.querySelector<HTMLElement>(selector),
      text: async () => {
        await element.updateComplete
        return must(root.textContent).replace(/\s+/g, ' ')
      },
      saveAll: async () => {
        must(root.querySelector<HTMLElement>('.all')).click()
        await waitUntil(() => element._saving, 'It did not start')
        await waitUntil(() => !element._saving, 'It did not end')
        await element.updateComplete
      },
    }
  }

  it('saves those with nothing to be asked, and says of the others why they are to be looked at', async () => {
    await createSong(chartText('Known', { chord: 'G' }), { importSource: 'file' }, db)
    await createSong(chartText('Same'), { importSource: 'file' }, db)
    await createSong('{title: Moved}\n{key: D}\n\n[D]Hello [G]there', { importSource: 'file' }, db)
    const clash = chartText('Differs').replace('[C]Holy is the Lord', '[F#]Holy is the [B]Lord')
    // (a 1st ending marked on its first bar alone, with another before its repeat sign: it may be read wrong)
    const sung = (number: number, words: string, over: object = {}) =>
      bar(
        words.split(' ').map((word, start) => note('C', 4, { syllables: [word], start })),
        { number, ...over }
      )
    const ending = (label: string) => ({
      ending: { label, start: true, stop: true, closed: true },
    })
    const doubtful = writeMusicXml(
      melodyOf('Doubtful', [
        sung(1, 'Holy is the Lord', { section: 'VERSE 1', repeatStart: true }),
        sung(2, 'our God almighty', ending('1')),
        bar([note('C')], { number: 3 }),
        bar([note('C')], { number: 4, barline: 'repeat-end' }),
        sung(5, 'our God forever', ending('2')),
      ])
    )
    const songs = [
      waiting('New'),
      own('Mine'),
      own('Known'),
      own('Same'),
      own('Moved', '{title: Moved}\n{key: C}\n\n[C]Hello [F]there'),
      waiting('Differs', { chordpro: clash }),
      waiting('Doubtful', {
        chordpro:
          '{title: Doubtful}\n{key: C}\n\n{comment: Verse 1}\n[C]Holy is the Lord our God almighty our God forever\n',
        musicxml: doubtful,
      }),
    ].map(numbered)
    const { saveAll, left, sent, text, $ } = await list(songs)
    await saveAll()
    const said = await text()
    expect([...left.values()].map(({ import: { title } }) => title)).to.deep.equal([
      'Known',
      'Differs',
      'Doubtful',
    ])
    expect(said).to.contain('4 songs are in your library.')
    expect(said).to.contain('Its order may be wrong')
    expect(said).to.contain('You already have it, with another chart')
    expect(said).to.contain('Its lead sheet and its ChordPro differ')
    // (one trip for the lot, with the PDFs of those that have one)
    expect(sent).to.have.length(1)
    const titles = (await db.getAllSongs()).map(({ title }) => title)
    expect(titles).to.include.members(['New', 'Mine', 'Moved'])
    expect(titles).to.not.include('Differs')
    // (and what is left is not offered to be saved with the others again)
    expect(Boolean($('.all'))).to.equal(false)
  })

  it('has no such button for one song, and says when none could be saved', async () => {
    const one = await list([numbered(own('Alone'), 1)])
    expect(Boolean(one.$('.all'))).to.equal(false)
    for (const title of ['A', 'B'])
      await createSong(chartText(title, { chord: 'G' }), { importSource: 'file' }, db)
    const two = await list([numbered(own('A'), 1), numbered(own('B'), 2)])
    await two.saveAll()
    expect(two.sent).to.deep.equal([])
    expect(await two.text()).to.contain('No songs were saved')
  })

  it('sends them twenty at a time, and is empty at the end, which it says', async () => {
    const songs = Array.from({ length: 23 }, (_, i) => numbered(own(`Song ${i}`), i))
    const { saveAll, sent, left, text } = await list(songs)
    await saveAll()
    expect(sent).to.have.length(2)
    expect(left.size).to.equal(0)
    expect(await text()).to.contain('23 songs are in your library.')
  })

  it('says who imported them', async () => {
    const { worker, uninstall } = installFakeAuthWorker()
    const user = { name: 'Jo', email: 'jo@example.com' }
    worker.stored = { blob: '', metadata: { user } as never, updated_at: '' }
    try {
      const { saveAll } = await list([numbered(own('P'), 1), numbered(own('Q'), 2)])
      await saveAll()
      expect((await db.getAllSongs()).map(({ importUser }) => importUser)).to.deep.equal([
        'Jo',
        'Jo',
      ])
    } finally {
      uninstall()
    }
  })

  it('does not offer the songs it has saved again while the list is read', async () => {
    const { element, $ } = await list([numbered(own('R'), 1), numbered(own('S'), 2)])
    const { list: read } = element.api
    let offered = false
    element.api = {
      ...element.api,
      list: async () => {
        await element.updateComplete
        offered ||= Boolean($('.all'))
        return read()
      },
    }
    must($('.all')).click()
    await waitUntil(() => element._songs?.length === 0)
    expect(offered).to.equal(false)
  })

  it('goes on from where it was when it fails, with nothing saved twice', async () => {
    const songs = [numbered(own('One'), 1), numbered(own('Two'), 2)]
    const { element, saveAll, left } = await list(songs)
    const { keep } = element
    element.keep = async () => {
      throw new Error('down')
    }
    await saveAll()
    expect(must(shownToast()).message).to.equal("Couldn't save all the songs.")
    expect(left.size).to.equal(2)
    expect(element._saved).to.equal(null)
    element.keep = keep
    must(must(shownToast()).action).run()
    await waitUntil(() => left.size === 0)
    expect(await db.getAllSongs()).to.have.length(2)
  })

  it('saves in the library that is chosen', async () => {
    const other = await createSpace(`Else ${crypto.randomUUID().slice(0, 8)}`)
    spaces.push(other.id)
    const { $, element, saveAll } = await list([numbered(own('X'), 1), numbered(own('Y'), 2)])
    const select = $('.space') as HTMLSelectElement
    select.value = other.id
    select.dispatchEvent(new Event('change'))
    await element.updateComplete
    await saveAll()
    expect(await db.getAllSongs()).to.have.length(0)
    expect(await (await openSpace(other.id)).getAllSongs()).to.have.length(2)
  })
})
