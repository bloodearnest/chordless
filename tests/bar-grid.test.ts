import { expect, fixture, html } from '@open-wc/testing'
import type { BarGrid } from '../src/components/bar-grid.ts'
import '../src/components/bar-grid.ts'
import type { PlacedBar, PlacedChord } from '../src/js/section-bars.ts'

const { describe, it } = window

const bar = (
  chords: [number, string, PlacedChord['how']?][],
  over: Partial<PlacedBar> = {}
): PlacedBar => ({
  measure: 0,
  chords: chords.map(([beat, text, how = 'exact']) => ({ beat, text, how })),
  beats: 4,
  beatType: 4,
  barline: 'single',
  repeatStart: false,
  ending: null,
  section: null,
  ...over,
})

describe('bar-grid', () => {
  const show = async (bars: PlacedBar[], columns = 4) => {
    const el = await fixture<BarGrid>(html`<bar-grid style="width: 800px"></bar-grid>`)
    el.bars = bars
    await el.updateComplete
    el.setLayout({ columns, scale: 1 })
    await el.updateComplete
    return el
  }
  const bars = (el: BarGrid) =>
    [...(el.shadowRoot?.querySelectorAll('.bar') ?? [])] as HTMLElement[]

  it('shows nothing without bars', async () => {
    const el = await show([])
    expect(el.shadowRoot?.querySelector('.grid')).to.equal(null)
  })

  it('makes every bar the same width, however many chords it has', async () => {
    const el = await show([
      bar([[0, 'G']]),
      bar([
        [0, 'C'],
        [2, 'D'],
      ]),
      bar([[0, 'Em']]),
      bar([[0, 'A']]),
    ])
    const widths = bars(el).map(b => Math.round(b.getBoundingClientRect().width))
    expect(new Set(widths).size).to.equal(1)
    expect(el.shadowRoot?.querySelectorAll('chord-display')).to.have.length(5)
  })

  it('puts a chord at its beat: the second of two is in the second half of the bar', async () => {
    const el = await show([
      bar([
        [0, 'C'],
        [2, 'D'],
      ]),
    ])
    const [first, second] = [...(el.shadowRoot?.querySelectorAll('.chord') ?? [])].map(c =>
      c.getBoundingClientRect()
    )
    const cell = bars(el)[0].getBoundingClientRect()
    expect(first.left - cell.left).to.be.lessThan(cell.width / 4)
    expect(second.left - cell.left).to.be.greaterThan(cell.width * 0.4)
  })

  it('chooses how many bars go on a line from its width, and rows line up under each other', async () => {
    const five = [
      bar([[0, 'G']]),
      bar([[0, 'C']]),
      bar([[0, 'D']]),
      bar([[0, 'Em']]),
      bar([[0, 'A']]),
    ]
    const el = await fixture<BarGrid>(html`<bar-grid style="width: 300px"></bar-grid>`)
    el.bars = five
    await el.updateComplete
    await new Promise(resolve => setTimeout(resolve, 50))
    await el.updateComplete
    // (what the page chose, however many that is: not 8, for five bars in 300 pixels)
    expect(el.columns).to.be.lessThan(8)
    const lefts = bars(el).map(b => Math.round(b.getBoundingClientRect().left))
    expect(lefts[el.columns]).to.equal(lefts[0])
    expect(lefts[1]).to.be.greaterThan(lefts[0])
  })

  it('shows a bar with no chord as the chord before it again, and slashes for the beats before the first chord', async () => {
    const el = await show([bar([[0, 'G']]), bar([]), bar([[2, 'D']])])
    expect(bars(el)[1].textContent?.trim()).to.equal('G')
    expect([...bars(el)[2].querySelectorAll('.carry')].map(c => c.textContent)).to.deep.equal([
      '/',
      '/',
    ])
  })

  it('marks a chord the sheet only has something like, and one it has nothing for', async () => {
    const el = await show([
      bar([
        [0, 'G'],
        [1, 'Em', 'inferred'],
        [2, 'D/F#', 'near'],
      ]),
    ])
    const chords = [...(el.shadowRoot?.querySelectorAll('.chord') ?? [])]
    expect(chords.map(c => c.className.trim())).to.deep.equal([
      'chord exact',
      'chord inferred',
      'chord near',
    ])
    expect(chords[1].getAttribute('title')).to.contain('no chord')
  })

  it('draws repeat signs, endings and a double bar', async () => {
    const el = await show([
      bar([[0, 'G']], { repeatStart: true }),
      bar([[0, 'C']], { barline: 'repeat-end' }),
      bar([[0, 'D']], { ending: '1', barline: 'double' }),
    ])
    const [a, b, c] = bars(el)
    expect(a.classList.contains('repeat-start')).to.equal(true)
    expect(b.classList.contains('repeat-end')).to.equal(true)
    expect(c.classList.contains('double-end')).to.equal(true)
    expect(c.querySelector('.ending')?.textContent).to.equal('1.')
  })

  it('settles on a layout and stays there: measuring the chords after shrinking them does not shrink them again', async () => {
    // (tight bars, chords on adjacent beats, in a phone's width: the case that needs the chords shrunk)
    const tight = Array.from({ length: 8 }, () =>
      bar([
        [0, 'D2/F#'],
        [1, 'E2/G#'],
        [2, 'Esus'],
        [3, 'E'],
      ])
    )
    const el = await fixture<BarGrid>(html`<bar-grid style="width: 390px"></bar-grid>`)
    el.bars = tight
    await el.updateComplete
    await new Promise(resolve => setTimeout(resolve, 100))
    const settled = `${el.columns}@${el.scale}`
    await new Promise(resolve => setTimeout(resolve, 200))
    expect(`${el.columns}@${el.scale}`).to.equal(settled)
    expect(el.columns).to.be.lessThan(4)
  })

  it('ends a line at a double bar or the end of a repeat, and starts one at the start of a repeat', async () => {
    const el = await show([
      bar([[0, 'G']]),
      bar([[0, 'C']], { barline: 'double' }),
      bar([[0, 'D']], { repeatStart: true }),
      bar([[0, 'Em']], { barline: 'repeat-end' }),
      bar([[0, 'A']]),
    ])
    // (a line is the bars with the same top)
    const tops = bars(el).map(b => Math.round(b.getBoundingClientRect().top))
    const rows = [...new Set(tops)].map(top => tops.filter(t => t === top).length)
    expect(rows).to.deep.equal([2, 2, 1])
  })

  it('draws a first and second time bracket over the bars it covers, with its number once', async () => {
    const el = await show([
      bar([[0, 'G']]),
      bar([[0, 'C']], { ending: '1' }),
      bar([[0, 'D']], { ending: '1', barline: 'repeat-end' }),
      bar([[0, 'A']], { ending: '2' }),
    ])
    const covered = bars(el).map(b => b.classList.contains('has-ending'))
    expect(covered).to.deep.equal([false, true, true, true])
    const labels = [...(el.shadowRoot?.querySelectorAll('.ending') ?? [])].map(e => e.textContent)
    expect(labels).to.deep.equal(['1.', '2.'])
  })

  it('draws no chord as a bar of rest: its own look, not a chord’s', async () => {
    const el = await show([bar([[0, 'G']]), bar([[0, 'N.C.']])])
    const chords = [...(el.shadowRoot?.querySelectorAll('.chord') ?? [])]
    expect(chords.map(c => c.classList.contains('rest'))).to.deep.equal([false, true])
  })

  it('marks the beats before a chord on the second or fourth beat with a slash, and not the halves of a bar', async () => {
    const el = await show([
      bar([[0, 'C']]),
      bar([
        [0, 'G'],
        [3, 'D'],
      ]),
      bar([
        [0, 'Am'],
        [2, 'F'],
      ]),
    ])
    const slashes = bars(el).map(b => b.querySelectorAll('.carry').length)
    expect(slashes).to.deep.equal([0, 2, 0])
  })

  it('shows a bar with no chord after a bar of several as the last of them, again', async () => {
    const el = await show([
      bar([
        [0, 'G'],
        [2, 'D'],
      ]),
      bar([]),
      bar([[0, 'C']]),
      bar([]),
    ])
    expect(bars(el)[1].textContent?.trim()).to.equal('D')
    expect(bars(el)[3].textContent?.trim()).to.equal('C')
  })

  it('does not make a bar longer than about nine chord heights, however wide the page', async () => {
    const el = await fixture<BarGrid>(
      html`<bar-grid style="width: 2000px; --font-chords: 20px"></bar-grid>`
    )
    el.bars = [bar([[0, 'G']]), bar([[0, 'C']]), bar([[0, 'D']]), bar([[0, 'Em']])]
    await el.updateComplete
    await new Promise(resolve => setTimeout(resolve, 50))
    const widths = bars(el).map(b => b.getBoundingClientRect().width)
    expect(Math.max(...widths)).to.be.at.most(20 * 9 + 2)
  })

  it('does not make its chords again when the bars to a line change: a new chord is measured before it is drawn', async () => {
    const el = await fixture<BarGrid>(html`<bar-grid style="width: 800px"></bar-grid>`)
    el.bars = Array.from({ length: 8 }, (_, i) =>
      bar([[0, ['G', 'C', 'D', 'Em'][i % 4] as string]])
    )
    await el.updateComplete
    await new Promise(resolve => setTimeout(resolve, 150))
    const wide = el.columns
    const before = [...(el.shadowRoot?.querySelectorAll('chord-display') ?? [])]
    // (a narrow page: fewer bars to a line, so bars move to other lines)
    el.style.width = '120px'
    await new Promise(resolve => setTimeout(resolve, 300))
    expect(el.columns).to.be.lessThan(wide)
    const after = [...(el.shadowRoot?.querySelectorAll('chord-display') ?? [])]
    expect(after).to.have.length(8)
    expect(after.filter((chord, i) => chord !== before[i])).to.have.length(0)
  })

  it('settles with several grids on a page at the widths that made it flip: it measured chords it had not drawn yet', async () => {
    const tight = () =>
      Array.from({ length: 8 }, () =>
        bar([
          [0, 'Bb/C'],
          [2, 'F/C'],
        ])
      )
    for (const width of [360, 390, 420, 470]) {
      const page = await fixture<HTMLElement>(
        html`<div style="width: ${width}px"><bar-grid></bar-grid><bar-grid></bar-grid><bar-grid></bar-grid></div>`
      )
      const grids = [...page.querySelectorAll<BarGrid>('bar-grid')]
      grids.forEach((grid, k) => {
        grid.bars =
          k === 1
            ? tight()
            : [
                bar([[0, 'G']]),
                bar([
                  [0, 'Am'],
                  [2, 'F'],
                ]),
                bar([[0, 'C']]),
              ]
      })
      await Promise.all(grids.map(g => g.updateComplete))
      await new Promise(resolve => setTimeout(resolve, 100))
      const settled = grids.map(g => `${g.columns}@${g.scale}`).join()
      await new Promise(resolve => setTimeout(resolve, 200))
      expect(grids.map(g => `${g.columns}@${g.scale}`).join(), `at ${width}`).to.equal(settled)
    }
  })

  it('starts a slash where a chord would, the same space after the barline', async () => {
    const el = await show([bar([[0, 'E']]), bar([[2, 'D']])])
    const [first, second] = bars(el)
    const chordAt =
      (first.querySelector('.chord') as HTMLElement).getBoundingClientRect().left -
      first.getBoundingClientRect().left
    const slashAt =
      (second.querySelector('.carry') as HTMLElement).getBoundingClientRect().left -
      second.getBoundingClientRect().left
    expect(Math.abs(slashAt - chordAt)).to.be.lessThan(2)
  })

  it('puts the chords and the slashes of a bar on one line: a chord before the slashes is not pushed below them', async () => {
    // (C on the first beat, slashes on the second and third, G on the fourth: the slashes come first in the markup, in later columns)
    const el = await show([
      bar([
        [0, 'C'],
        [3, 'G'],
      ]),
    ])
    const cells = [...(el.shadowRoot?.querySelectorAll('.chord, .carry') ?? [])]
    expect(cells).to.have.length(4)
    const tops = new Set(cells.map(c => Math.round(c.getBoundingClientRect().top)))
    expect(tops.size).to.equal(1)
  })
})
