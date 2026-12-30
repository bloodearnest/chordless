/** Saving all the waiting songs that need no looking at (src/js/import/save-ready.ts), from the list (import-queue.ts), into a real library */
import { expect, fixture, html } from '@open-wc/testing'
import type { ImportQueue } from '../src/components/import-queue.ts'
import '../src/components/import-queue.ts'
import { setRouter } from '../src/js/app/navigation.ts'
import { type ChordlessDB, openSpace } from '../src/js/db.ts'
import { savedSongsIn } from '../src/js/import/saved-songs.ts'
import type { songImports, WaitingImport } from '../src/js/import/song-imports.ts'
import { createSong } from '../src/js/library/song-add.ts'
import { writeMusicXml } from '../src/js/score/score-musicxml.ts'
import { getDefaultSpaceId, setDefaultSpaceId } from '../src/js/spaces/default-space.ts'
import { createSpace, deleteSpace } from '../src/js/spaces/space.ts'
import { installFakeAuthWorker } from './fake-auth-worker.ts'
import { must } from './must.ts'
import { bar, melodyOf, note } from './score-build.ts'
import { clearToasts, shownToast, suppressConsoleLogs, waitUntil } from './test-helpers.ts'
import { chartText, own, waiting } from './waiting-songs.ts'

const { describe, it, beforeEach, afterEach } = window

suppressConsoleLogs()

const ccliOf = (id: number) => String(1_000_000 + id)
/** A waiting song with an id and a CCLI number of its own: these all have the same words, and without a number would be the same song */
const numbered = (whole: WaitingImport, id: number): WaitingImport => ({
  ...whole,
  import: { ...whole.import, id: `01SONG${id}`, ccli: ccliOf(id) },
})

describe('saving all the waiting songs', () => {
  let before: string | null
  let spaces: string[]
  let db: ChordlessDB
  let visited: string[]

  beforeEach(async () => {
    before = getDefaultSpaceId()
    const space = await createSpace(`All ${crypto.randomUUID().slice(0, 8)}`)
    spaces = [space.id]
    setDefaultSpaceId(space.id)
    db = await openSpace(space.id)
    visited = []
    setRouter({
      navigate: async (url: string) => {
        visited.push(url)
        return true
      },
    } as never)
  })

  afterEach(async () => {
    setRouter(null as never)
    for (const id of spaces) await deleteSpace(id)
    setDefaultSpaceId(before)
    await clearToasts()
  })

  /** The songs that it went on to ask about, in the order they were saved */
  const askedAbout = async () => {
    expect(visited).to.have.length(1)
    const asked = must(savedSongsIn(new URL(must(visited[0]), location.href).searchParams))
    const saved = await openSpace(asked.spaceId)
    return Promise.all(
      asked.songs.map(async ({ uuid, key }) => `${must(await saved.getSong(uuid)).title} ${key}`)
    )
  }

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
    // (each the one with its number below)
    const has = (id: number, text: string) =>
      createSong(text, { importSource: 'file', ccliNumber: ccliOf(id) }, db)
    await has(2, chartText('Known', { chord: 'G' }))
    await has(3, chartText('Same'))
    await has(4, '{title: Moved}\n{key: D}\n\n{comment: Verse}\n[D]Hello [G]there')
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
      own('Moved', '{title: Moved}\n{key: C}\n\n{comment: Verse}\n[C]Hello [F]there'),
      own('Unnamed', '{title: Unnamed}\n{key: C}\n\n[C]Hello [F]there'),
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
      'Unnamed',
      'Differs',
      'Doubtful',
    ])
    expect(said).to.contain('Its sections have no names')
    expect(await askedAbout()).to.deep.equal(['New C', 'Mine C', 'Same C', 'Moved C'])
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
    // (they say why still, when the person comes back to them)
    const back = await list([...left.values()])
    expect(await back.text()).to.contain('Its order may be wrong')
    expect(Boolean(back.$('.all'))).to.equal(false)
  })

  it('leaves a song that the library may have under another name', async () => {
    await createSong(chartText('How Great The Chasm'), { importSource: 'file' }, db)
    const { saveAll, left, text } = await list([
      numbered(waiting('Living Hope'), 1),
      numbered(own('Else', '{title: Else}\n{comment: Verse}\n[C]Another song altogether'), 2),
    ])
    await saveAll()
    expect([...left.values()].map(({ import: { title } }) => title)).to.deep.equal(['Living Hope'])
    expect(await text()).to.contain('You already have it, with another chart')
  })

  it('has no such button for one song, and says when none could be saved', async () => {
    const one = await list([numbered(own('Alone'), 1)])
    expect(Boolean(one.$('.all'))).to.equal(false)
    for (const [i, title] of ['A', 'B'].entries())
      await createSong(
        chartText(title, { chord: 'G' }),
        { importSource: 'file', ccliNumber: ccliOf(i + 1) },
        db
      )
    const two = await list([numbered(own('A'), 1), numbered(own('B'), 2)])
    await two.saveAll()
    expect(two.sent).to.deep.equal([])
    expect(await two.text()).to.contain('No songs were saved')
    expect(visited).to.have.length(0)
  })

  it('sends them twenty at a time, and asks about them all', async () => {
    const songs = Array.from({ length: 23 }, (_, i) => numbered(own(`Song ${i}`), i))
    const { saveAll, sent, left } = await list(songs)
    await saveAll()
    expect(sent).to.have.length(2)
    expect(left.size).to.equal(0)
    expect(await askedAbout()).to.have.length(23)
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
    expect(visited).to.have.length(0)
    element.keep = keep
    must(must(shownToast()).action).run()
    await waitUntil(() => left.size === 0)
    expect(await db.getAllSongs()).to.have.length(2)
    await waitUntil(() => visited.length)
    expect(await askedAbout()).to.have.length(2)
  })

  it('does not ask again for those that were sent before it failed, and asks about them with the rest', async () => {
    const songs = Array.from({ length: 22 }, (_, i) => numbered(own(`Long ${i}`), i))
    const { element, saveAll, left } = await list(songs)
    const { keep } = element
    let times = 0
    element.keep = async (...sent) => {
      if (++times === 2) throw new Error('down')
      return keep(...sent)
    }
    await saveAll()
    expect(left.size).to.equal(2)
    must(must(shownToast()).action).run()
    await waitUntil(() => visited.length)
    expect(left.size).to.equal(0)
    expect(await askedAbout()).to.have.length(22)
  })

  it('takes nobody away from another page they have gone to while they were saved', async () => {
    const { element, $, left } = await list([numbered(own('Away'), 1), numbered(own('Gone'), 2)])
    must($('.all')).click()
    await waitUntil(() => element._saving)
    element.remove()
    await waitUntil(() => !element._saving)
    expect(left.size).to.equal(0)
    expect(visited).to.have.length(0)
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
    expect(await askedAbout()).to.deep.equal(['X C', 'Y C'])
  })
})
