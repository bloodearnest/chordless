/**
 * A song, as both pages show it (src/components/song-content.ts): its chart, its lead sheet in the chart's place, and the order beside it.
 * What each page gives it is in their own tests (setlist-page-*.test.ts, library-song-shown.test.ts).
 */
import { expect, fixture, html } from '@open-wc/testing'
import type { ScoreView } from '../src/components/score-view.ts'
import type { SongContent } from '../src/components/song-content.ts'
import '../src/components/song-content.ts'
import type { SongDisplay } from '../src/components/song-display.ts'
import { SongSection } from '../src/components/song-section.ts'
import { ChordProParser } from '../src/js/chart/parser.ts'
import { must } from './must.ts'
import { bar, melodyOf, note } from './score-build.ts'

const { describe, it } = window

const parse = (chart: string) => new ChordProParser().parse(chart)
const CHART = '{title: A}\n{key: C}\n\n{comment: Intro}\n[G]\n\n{comment: Verse}\n[C]Lord'
const melody = melodyOf('Song', [
  bar([note('E', 5, { cue: true, duration: 4 })], { number: 1, section: 'INTRO' }),
  bar([note('C', 4, { duration: 4, syllables: ['Lord'] })], { number: 2, section: 'VERSE' }),
])

describe('a song’s content', () => {
  async function show(set: Partial<SongContent> = {}) {
    const parsed = parse(CHART)
    const content = await fixture<SongContent>(
      html`<song-content .parsed=${parsed}></song-content>`
    )
    Object.assign(content, set)
    await content.updateComplete
    return content
  }
  const chart = (content: SongContent) => must(content.querySelector<SongDisplay>('song-display'))
  const sheet = (content: SongContent) => content.querySelector<ScoreView>('score-view')
  /** Which of the two is seen */
  const seen = (content: SongContent) => [
    ...(chart(content).style.display === 'none' ? [] : ['chart']),
    ...(sheet(content) && !sheet(content)?.hidden ? ['sheet'] : []),
  ]
  /** How many sections are drawn while something is done */
  async function drawnBy(content: SongContent, change: () => void) {
    let drawn = 0
    const { render } = SongSection.prototype
    SongSection.prototype.render = function () {
      drawn++
      return render.call(this)
    }
    try {
      change()
      await content.updateComplete
    } finally {
      SongSection.prototype.render = render
    }
    return drawn
  }

  it('is its chart, or its lead sheet in the chart’s place, once it is asked for', async () => {
    const content = await show({ score: { melody, key: 'C' }, sheetKey: 'D' })
    expect(seen(content)).to.deep.equal(['chart'])
    expect(sheet(content)).to.equal(null)
    content.asSheet = true
    await content.updateComplete
    expect(seen(content)).to.deep.equal(['sheet'])
    expect(sheet(content)?.songKey).to.equal('D')
    const engraved = sheet(content)
    content.asSheet = false
    await content.updateComplete
    expect(seen(content)).to.deep.equal(['chart'])
    // (it is there still, to be shown again as it is)
    expect(sheet(content) === engraved).to.equal(true)
  })

  it('stays its chart when it has no lead sheet, whatever is asked', async () => {
    const content = await show({ asSheet: true })
    expect(seen(content)).to.deep.equal(['chart'])
  })

  it('keeps the lead sheet in place, and never shows the chart, when the song is in another key', async () => {
    const content = await show({ score: { melody, key: 'C' }, sheetKey: 'C', asSheet: true })
    const engraved = sheet(content)
    content.parsed = parse(CHART.replace('{key: C}', '{key: D}'))
    content.sheetKey = 'D'
    await content.updateComplete
    expect(sheet(content) === engraved).to.equal(true)
    expect(sheet(content)?.songKey).to.equal('D')
    expect(seen(content)).to.deep.equal(['sheet'])
  })

  it('gives the sections the notes of the lead sheet they have, and takes them away', async () => {
    const content = await show({ score: { melody, key: 'C' } })
    expect(chart(content).bars?.measures[0]).to.deep.equal([0])
    content.score = null
    await content.updateComplete
    expect(chart(content).bars).to.equal(null)
  })

  it('draws no section again for a lead sheet it has, as a song that is come to again is given', async () => {
    const content = await show({ score: { melody, key: 'C' } })
    const same = await drawnBy(content, () => {
      content.score = { melody, key: 'C' }
    })
    expect(same).to.equal(0)
    const other = await drawnBy(content, () => {
      content.score = { melody, key: 'D' }
    })
    expect(other).to.be.greaterThan(0)
  })

  it('draws only the section that is shown another way', async () => {
    const content = await show()
    const shown = { hideMode: 'none', isCollapsed: false, isHidden: false } as const
    content.states = [{ ...shown }, { ...shown }]
    await content.updateComplete
    const drawn = await drawnBy(content, () => {
      content.states = [{ ...shown }, { ...shown, isHidden: true }]
    })
    expect(drawn).to.equal(1)
  })
})
