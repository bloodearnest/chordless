/** What a PDF chart is of (src/components/chart-match.ts): the library's song, those it may be, or where to find it */
import { expect, fixture, html } from '@open-wc/testing'
import type { ChartMatch, MatchedChart } from '../src/components/chart-match.ts'
import '../src/components/chart-match.ts'
import { setRouter } from '../src/js/app/navigation.ts'
import { type ChordlessDB, openSpace } from '../src/js/db.ts'
import { parseChartText, songOfChart } from '../src/js/import/email-setlist.ts'
import { matchLibrary } from '../src/js/import/import-plan.ts'
import { libraryForMatching } from '../src/js/import/import-setlist.ts'
import { createSong } from '../src/js/library/song-add.ts'
import { createSetlist } from '../src/js/setlist/new-setlist.ts'
import { createSpace, deleteSpace } from '../src/js/spaces/space.ts'
import { must } from './must.ts'
import { clearToasts, shownToast, suppressConsoleLogs, waitUntil } from './test-helpers.ts'

const { describe, it, beforeEach, afterEach } = window

suppressConsoleLogs()

describe('chart-match', () => {
  let db: ChordlessDB
  let spaceId: string
  let visited: string[]

  beforeEach(async () => {
    spaceId = (await createSpace(`Match ${crypto.randomUUID().slice(0, 8)}`)).id
    db = await openSpace(spaceId)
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
    await deleteSpace(spaceId)
    await clearToasts()
  })

  async function shown(name: string) {
    const song = songOfChart(parseChartText('', name))
    const chart: MatchedChart = { song, match: matchLibrary(song, await libraryForMatching(db)) }
    const element = await fixture<ChartMatch>(
      html`<chart-match .chart=${chart} .db=${db}></chart-match>`
    )
    const root = must(element.shadowRoot)
    return {
      element,
      $: (selector: string) => root.querySelector<HTMLElement>(selector),
      text: () => must(root.textContent).replace(/\s+/g, ' '),
    }
  }
  const have = (title: string) => createSong(`{title: ${title}}\n{key: D}\n\n[D]Words`, {}, db)
  const setlistOn = async (date: string, name = '') => {
    const setlist = createSetlist({ date, name } as never)
    await db.addSetlist(setlist)
    return setlist.id
  }

  it('adds the library’s song to the next setlist, or another, in the chart’s key', async () => {
    const { uuid } = await have('Great Is He')
    const [late, next] = [await setlistOn('2099-02-01', 'Later'), await setlistOn('2099-01-04')]
    await setlistOn('2020-01-05')
    const { element, $, text } = await shown('Great Is He-chords-G.pdf')
    await waitUntil(() => element._found)
    await element.updateComplete
    expect(text()).to.contain('Great Is He is in your library.')
    expect($('.open')?.getAttribute('href')).to.equal(`/songs/${uuid}`)
    expect(element._setlistId).to.equal(next)
    must($('.add')).click()
    await waitUntil(() => visited.length)
    expect(visited).to.deep.equal([`/setlist/${next}`])
    expect(
      must(await db.getSetlist(next)).songs.map(({ songUuid, key }) => [songUuid, key])
    ).to.deep.equal([[uuid, 'G']])

    const select = $('select') as HTMLSelectElement
    select.value = late
    select.dispatchEvent(new Event('change'))
    must($('.add')).click()
    await waitUntil(() => visited.length === 2)
    expect(must(await db.getSetlist(late)).songs).to.have.length(1)
  })

  it('offers the latest setlist where none is to come, none where there is none, and says when it has gone', async () => {
    await have('Great Is He')
    const none = await shown('Great Is He-chords-G.pdf')
    await waitUntil(() => none.element._found)
    await none.element.updateComplete
    expect(none.$('.add')).to.equal(null)
    const past = await setlistOn('2020-01-05')
    const { element, $ } = await shown('Great Is He-chords-G.pdf')
    await waitUntil(() => element._setlistId === past)
    await element.updateComplete
    await db.deleteSetlist(past)
    must($('.add')).click()
    await waitUntil(() => shownToast())
    expect(must(shownToast()).message).to.contain("Couldn't save Great Is He")
    must(must(shownToast()).action).run()
    expect(visited).to.have.length(0)
  })

  it('has the person say which song it is where it is not sure, and says where to find one that is not there', async () => {
    await have('Charlie Song')
    const { element, $, text } = await shown('Charlie Song Live-chords-G.pdf')
    expect(text()).to.contain('Not in your library')
    must($('.use')).click()
    await waitUntil(() => element._found)
    await element.updateComplete
    expect(text()).to.contain('Charlie Song is in your library.')

    const nowhere = await shown('Something Else Entirely-chords-A.pdf')
    expect(nowhere.$('.use')).to.equal(null)
    expect(nowhere.$('a')?.getAttribute('href')).to.contain('songselect.ccli.com/search')
    expect(
      (await fixture<ChartMatch>(html`<chart-match></chart-match>`)).shadowRoot?.textContent?.trim()
    ).to.equal('')
  })
})
