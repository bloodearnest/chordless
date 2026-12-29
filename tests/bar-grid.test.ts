import { expect, fixture, html } from '@open-wc/testing'
import type { BarGrid } from '../src/components/bar-grid.ts'
import '../src/components/bar-grid.ts'
import { fitOf, forgetGrid, reportSize } from '../src/js/chart/bar-columns.ts'
import type { PlacedBar, PlacedChord } from '../src/js/chart/section-bars.ts'

const { describe, it } = window

const bar = (
  chords: [number, string, PlacedChord['how']?, string?][],
  over: Partial<PlacedBar> = {}
): PlacedBar => ({
  measure: 0,
  chords: chords.map(([beat, text, how = 'exact', sheet]) => ({ beat, text, how, sheet })),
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
    el.setLayout({ columns, scale: 1, cell: 180 })
    await el.updateComplete
    return el
  }
  const bars = (el: BarGrid) =>
    [...(el.shadowRoot?.querySelectorAll('.bar') ?? [])] as HTMLElement[]

  describe('annotations over its bars', () => {
    const SONG = ['C', 'G', 'Am', 'F', 'C', 'G'].map((chord, i) =>
      bar([[0, chord]], { measure: 10 + i })
    )
    const frames = async () => {
      for (let i = 0; i < 4; i++) await new Promise(resolve => requestAnimationFrame(resolve))
    }
    async function noted(notes: [number, string][]) {
      const el = await show(SONG)
      // (as a page has it, where the test page has no stylesheet)
      el.style.setProperty('--font-annotation', '18px')
      el.notes = new Map(notes.map(([at, text]) => [at, [{ id: text, text, shared: false }]]))
      el.annotatable = true
      await el.updateComplete
      await frames()
      const rectOf = (text: string) =>
        [...(el.shadowRoot?.querySelectorAll('.notes > span') ?? [])]
          .find(each => each.textContent?.trim() === text)
          ?.getBoundingClientRect() as DOMRect
      return { el, rectOf, rows: el.shadowRoot?.querySelectorAll('.notes').length }
    }
    const barRect = (el: BarGrid, at: number) =>
      (bars(el)[at] as HTMLElement).getBoundingClientRect()

    it('are in a row over their line of bars, each at its bar, and there is none over a line with none', async () => {
      const { el, rectOf, rows } = await noted([
        [1, 'soft'],
        [3, 'stop'],
      ])
      expect(rows).to.equal(1)
      for (const [at, text] of [
        [1, 'soft'],
        [3, 'stop'],
      ] as const) {
        expect(rectOf(text).left).to.be.closeTo(barRect(el, at).left, 1)
        expect(rectOf(text).bottom).to.be.at.most(barRect(el, at).top)
      }
      expect(rectOf('soft').right).to.be.at.most(rectOf('stop').left + 1)
      const second = await noted([[4, 'soft']])
      expect(second.rectOf('soft').top).to.be.at.least(barRect(second.el, 0).bottom)
      expect(bars(second.el)[0]?.getAttribute('tabindex')).to.equal('0')
    })

    it('have a row of their own where they are too long for the room before the next', async () => {
      const long =
        'much too long for the bar that it is over, as there is one over the next bar too'
      const { el, rectOf } = await noted([
        [0, long],
        [1, 'stop'],
      ])
      expect(rectOf(long).left).to.be.closeTo(barRect(el, 0).left, 1)
      expect(rectOf(long).width).to.be.above(barRect(el, 0).width * 2)
      expect(rectOf(long).bottom).to.be.at.most(rectOf('stop').top + 1)
      expect(rectOf('stop').left).to.be.closeTo(barRect(el, 1).left, 1)
      // (and beside it again once it is short)
      el.notes = new Map([
        [0, [{ id: 'a', text: 'soft', shared: false }]],
        [1, [{ id: 'b', text: 'stop', shared: false }]],
      ])
      await el.updateComplete
      await frames()
      expect(rectOf('soft').top).to.equal(rectOf('stop').top)
    })
  })

  it('shows nothing in a first bar with no chord, and takes a layout that has no say on the signature', async () => {
    const el = await show([bar([]), bar([[0, 'C']])])
    expect(bars(el)[0]?.querySelectorAll('.chord').length).to.equal(0)
    el.setLayout({ columns: 4, scale: 1, cell: 180 })
    el.setLayout({ columns: 4, scale: 1, cell: 180, sig: true })
    await el.updateComplete
    expect(bars(el).length).to.equal(2)
  })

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

  it('says on hover what the lead sheet chord was: the one a near chord was placed by', async () => {
    const el = await show([
      bar([
        [0, 'D/F#', 'near', 'D/G'],
        [2, 'A', 'exact', 'A'],
      ]),
    ])
    const [near, exact] = [...(el.shadowRoot?.querySelectorAll('.chord') ?? [])]
    expect(near.getAttribute('title')).to.contain('D/G')
    expect(exact.getAttribute('title') ?? '').to.equal('')
  })

  it('draws the barline a bar opens a line with, and the one it ends it with: a repeat sign, a double bar', async () => {
    const el = await show([
      bar([[0, 'G']], { repeatStart: true }),
      bar([[0, 'C']], { barline: 'repeat-end' }),
      bar([[0, 'D']], { barline: 'double' }),
    ])
    const [a, b, c] = bars(el)
    // (the first bar of a line has the line it opens with at its left, and every bar the line it closes with at its right)
    expect(a?.querySelector('.bl.left')?.classList.contains('repeat-start')).to.equal(true)
    expect(a?.querySelector('.bl.right')?.classList.contains('single')).to.equal(true)
    expect(b?.querySelector('.bl.left')).to.equal(null)
    expect(b?.querySelector('.bl.right')?.classList.contains('repeat-end')).to.equal(true)
    expect(c?.querySelector('.bl.left')?.classList.contains('single')).to.equal(true)
    expect(c?.querySelector('.bl.right')?.classList.contains('double')).to.equal(true)
  })

  it('has every barline flush with the edge of its bar, of whatever kind (right, but for the first of a line), and all in one colour', async () => {
    const el = await show(
      [
        bar([[0, 'G']], { repeatStart: true }),
        bar([[0, 'C']], { barline: 'repeat-end' }),
        bar([[0, 'D']]),
        bar([[0, 'Em']], { barline: 'double' }),
        bar([[0, 'A']]),
        bar([[0, 'B']], { barline: 'final' }),
      ],
      4
    )
    const lines = [...(el.shadowRoot?.querySelectorAll('.bl') ?? [])] as HTMLElement[]
    for (const line of lines) {
      const barBox = (line.parentElement as HTMLElement).getBoundingClientRect()
      const box = line.getBoundingClientRect()
      // (the line a bar closes with is flush with its right edge; the one a line opens with, at the first bar, flush with its left)
      const gap = line.classList.contains('left')
        ? box.left - barBox.left
        : barBox.right - box.right
      expect(Math.abs(gap), line.className).to.be.lessThan(1)
    }
    // (the bars of the lines are the same width, so the lines they start and end with are over one another)
    const lefts = bars(el)
      .filter(b => b.classList.contains('row-start'))
      .map(b => Math.round(b.getBoundingClientRect().left))
    expect(new Set(lefts).size).to.equal(1)
    const colours = new Set(
      lines.map(l => /rgb\([^)]*\)/.exec(getComputedStyle(l).backgroundImage)?.[0])
    )
    expect(colours.size).to.equal(1)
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
    const settled = `${el.columns}@${el.cell}`
    await new Promise(resolve => setTimeout(resolve, 200))
    expect(`${el.columns}@${el.cell}`).to.equal(settled)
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

  it('draws no first and second time bracket: it is a line over the bars that says nothing a chart section needs', async () => {
    const el = await show([
      bar([[0, 'G']]),
      bar([[0, 'C']], { ending: '1' }),
      bar([[0, 'D']], { ending: '1' }),
    ])
    expect(el.shadowRoot?.querySelector('.ending, .has-ending')).to.equal(null)
  })

  it('draws no chord as a bar of rest: its own look, not a chord’s', async () => {
    const el = await show([bar([[0, 'G']]), bar([[0, 'N.C.']])])
    const chords = [...(el.shadowRoot?.querySelectorAll('.chord') ?? [])]
    expect(chords.map(c => c.classList.contains('rest'))).to.deep.equal([false, true])
  })

  it('writes out the beats of a bar that has its chords anywhere but on the first, or the first and the third', async () => {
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
      bar([
        [0, 'A'],
        [2, 'B'],
        [3, 'C'],
      ]),
    ])
    const slashes = bars(el).map(b => b.querySelectorAll('.carry').length)
    expect(slashes).to.deep.equal([0, 2, 0, 1])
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

  it('does not make a bar longer than about five chord heights where its chords are short, however wide the page', async () => {
    const el = await fixture<BarGrid>(
      html`<bar-grid style="width: 2000px; --font-chords: 20px"></bar-grid>`
    )
    el.bars = [bar([[0, 'G']]), bar([[0, 'C']]), bar([[0, 'D']]), bar([[0, 'Em']])]
    await el.updateComplete
    await new Promise(resolve => setTimeout(resolve, 50))
    const widths = bars(el).map(b => b.getBoundingClientRect().width)
    // (five chord heights, and the page counts a bar's width in steps of 8 pixels)
    expect(Math.max(...widths)).to.be.at.most(20 * 5 + 8)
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
      const settled = grids.map(g => `${g.columns}@${g.cell}`).join()
      await new Promise(resolve => setTimeout(resolve, 200))
      expect(grids.map(g => `${g.columns}@${g.cell}`).join(), `at ${width}`).to.equal(settled)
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

  it('takes no part in the page’s layout where it is not on a screen (the paper of a print), and sets no cell width, so that a print can share out the line', async () => {
    const shown = await fixture<BarGrid>(
      html`<bar-grid style="width: 800px; --font-chords: 20px"></bar-grid>`
    )
    shown.bars = [bar([[0, 'G']]), bar([[0, 'C']]), bar([[0, 'D']]), bar([[0, 'Em']])]
    const paper = await fixture<BarGrid>(
      html`<bar-grid style="display: none; --font-chords: 20px"></bar-grid>`
    )
    paper.bars = [bar([[0, 'G']]), bar([[0, 'C']])]
    await shown.updateComplete
    await paper.updateComplete
    await new Promise(resolve => setTimeout(resolve, 200))
    // (the paper's width is 0: it did not make the shown grid one column wide)
    expect(shown.columns).to.equal(4)
    expect(shown.cell).to.be.greaterThan(0)
    expect(paper.cell).to.equal(0)
    const style = paper.shadowRoot?.querySelector('.grid')?.getAttribute('style') ?? ''
    expect(style).to.not.contain('--bar-cell')
    expect(shown.shadowRoot?.querySelector('.grid')?.getAttribute('style')).to.contain('--bar-cell')
  })

  it('gives a bar of two chords a cell of its own, widened where the line has room, so a section of them has four bars to a line', async () => {
    const el = await fixture<BarGrid>(
      html`<bar-grid style="width: 800px; --font-chords: 20px"></bar-grid>`
    )
    const two = bar([
      [0, 'D/F#'],
      [2, 'Em7'],
    ])
    el.bars = [
      bar([[0, 'G']]),
      two,
      bar([[0, 'C']]),
      bar([[0, 'A']]),
      bar([[0, 'E']]),
      two,
      bar([[0, 'F']]),
      bar([[0, 'G']]),
    ]
    await el.updateComplete
    await new Promise(resolve => setTimeout(resolve, 200))
    const tops = bars(el).map(b => Math.round(b.getBoundingClientRect().top))
    const perLine = [...new Set(tops)].map(top => tops.filter(t => t === top).length)
    expect(perLine).to.deep.equal([4, 4])
  })

  it('gives a bar that is too long for a cell two, and its line is two bars of two cells: no chord is made smaller', async () => {
    const el = await fixture<BarGrid>(
      html`<bar-grid style="width: 800px; --font-chords: 20px"></bar-grid>`
    )
    el.bars = [
      bar([[0, 'G']]),
      // (four chords: more than a cell can hold even widened and squeezed. A bar of two chords fits one)
      bar([
        [0, 'D/F#'],
        [1, 'Em7'],
        [2, 'Gmaj7'],
        [3, 'A7sus4'],
      ]),
      bar([[0, 'C']]),
      bar([[0, 'A']]),
    ]
    await el.updateComplete
    await new Promise(resolve => setTimeout(resolve, 200))
    const boxes = bars(el).map(b => b.getBoundingClientRect())
    // (two lines of two bars: the first two bars side by side, the other two below them)
    expect(Math.round(boxes[0].top)).to.equal(Math.round(boxes[1].top))
    expect(Math.round(boxes[2].top)).to.equal(Math.round(boxes[3].top))
    expect(boxes[2].top).to.be.greaterThan(boxes[0].top)
    // (every bar is the same width, two cells, and the barlines are over one another)
    expect(new Set(boxes.map(b => Math.round(b.width))).size).to.equal(1)
    expect(Math.round(boxes[0].left)).to.equal(Math.round(boxes[2].left))
    expect(Math.round(boxes[1].left)).to.equal(Math.round(boxes[3].left))
    // (and every chord is the same size)
    const sizes = new Set(
      [...(el.shadowRoot?.querySelectorAll('.chord') ?? [])].map(c => getComputedStyle(c).fontSize)
    )
    expect(sizes.size).to.equal(1)
  })

  it('has the slash in bold: it is as thick as the chords', async () => {
    const el = await show([
      bar([[2, 'D']]),
      bar([
        [0, 'G'],
        [3, 'D'],
      ]),
    ])
    const slash = el.shadowRoot?.querySelector('.carry') as HTMLElement
    expect(Number(getComputedStyle(slash).fontWeight)).to.be.at.least(600)
  })

  it('shows a time signature where it changes, stacked at the start of the bar, and not in a bar with the same as the one before', async () => {
    const el = await show([
      bar([[0, 'C']], { meter: '4/4' }),
      bar([[0, 'G']], { meter: '3/4', beats: 3 }),
      bar([[0, 'D']], { meter: '3/4', beats: 3 }),
      bar([[0, 'A']], { meter: '4/4' }),
    ])
    const sigs = bars(el).map(b =>
      [...b.querySelectorAll('.sig span')].map(s => s.textContent).join('/')
    )
    // (the first bar is the song's: 4/4 unless it says otherwise)
    expect(sigs).to.deep.equal(['', '3/4', '', '4/4'])
  })

  it('shows the time signature of the first bar where it is not the song’s', async () => {
    const el = await fixture<BarGrid>(html`<bar-grid style="width: 800px" meter="6/8"></bar-grid>`)
    el.bars = [
      bar([[0, 'C']], { meter: '6/8', beats: 2 }),
      bar([[0, 'G']], { meter: '3/8', beats: 1 }),
    ]
    await el.updateComplete
    await new Promise(resolve => setTimeout(resolve, 100))
    const sigs = bars(el).map(b =>
      [...b.querySelectorAll('.sig span')].map(s => s.textContent).join('/')
    )
    expect(sigs).to.deep.equal(['', '3/8'])
  })

  it('counts a bar in its own beats: a bar of 3 has three slots, and 5 five', async () => {
    const el = await show([
      bar(
        [
          [0, 'C'],
          [2, 'G'],
        ],
        { beats: 3 }
      ),
      bar(
        [
          [0, 'C'],
          [3, 'G'],
        ],
        { beats: 5 }
      ),
    ])
    const units = bars(el).map(b => b.style.getPropertyValue('--units'))
    expect(units).to.deep.equal(['6', '10'])
    // (3/4: two chords on the first and last beats are written out; 5/4: a slash on each beat between)
    expect(bars(el).map(b => b.querySelectorAll('.carry').length)).to.deep.equal([1, 2])
  })

  it('gives every bar of a section two cells where one bar takes two, so every line of it has two bars', async () => {
    const el = await fixture<BarGrid>(
      html`<bar-grid style="width: 800px; --font-chords: 20px"></bar-grid>`
    )
    el.bars = [
      bar([[0, 'G']]),
      // (four chords: more than a cell can hold even widened and squeezed. A bar of two chords fits one)
      bar([
        [0, 'D/F#'],
        [1, 'Em7'],
        [2, 'Gmaj7'],
        [3, 'A7sus4'],
      ]),
      bar([[0, 'C']]),
      bar([[0, 'A']]),
      bar([[0, 'E']]),
      bar([[0, 'B']]),
      bar([[0, 'F']]),
      bar([[0, 'G']]),
    ]
    await el.updateComplete
    await new Promise(resolve => setTimeout(resolve, 200))
    const tops = bars(el).map(b => Math.round(b.getBoundingClientRect().top))
    const perLine = [...new Set(tops)].map(top => tops.filter(t => t === top).length)
    expect(perLine).to.deep.equal([2, 2, 2, 2])
  })

  it('squeezes a long chord across and not up: the same height, narrower', async () => {
    const el = await show([
      bar([
        [0, 'G'],
        [2, 'D'],
      ]),
    ])
    const chord = el.shadowRoot?.querySelector('.chord chord-display') as HTMLElement
    const normal = chord.getBoundingClientRect()
    ;(bars(el)[0] as HTMLElement).style.setProperty('--bar-squeeze', '0.8')
    const squeezed = chord.getBoundingClientRect()
    expect(squeezed.width).to.be.lessThan(normal.width * 0.9)
    expect(Math.round(squeezed.height)).to.equal(Math.round(normal.height))
    expect(getComputedStyle(chord).transform).to.match(/^matrix\(0\.8, 0, 0, 1,/)
  })

  it('has the same space for a time signature in every bar of a section that shows one: the chords start at the same place', async () => {
    const el = await show([
      bar([[0, 'C']], { meter: '4/4' }),
      bar([[0, 'G']], { meter: '3/4', beats: 3 }),
      bar([[0, 'D']], { meter: '3/4', beats: 3 }),
    ])
    const starts = bars(el).map(
      b =>
        (b.querySelector('.chord') as HTMLElement).getBoundingClientRect().left -
        b.getBoundingClientRect().left
    )
    expect(Math.abs((starts[0] as number) - (starts[1] as number))).to.be.lessThan(1)
    expect(Math.abs((starts[1] as number) - (starts[2] as number))).to.be.lessThan(1)
    // (and so are the bars of another section of the page, that shows none: the chords line up from section to section)
    const plain = await show([bar([[0, 'C']], { meter: '4/4' }), bar([[0, 'G']], { meter: '4/4' })])
    await new Promise(resolve => setTimeout(resolve, 100))
    const plainChord = (plain.shadowRoot as ShadowRoot).querySelector('.chord') as HTMLElement
    const plainStart =
      plainChord.getBoundingClientRect().left -
      (bars(plain)[0] as HTMLElement).getBoundingClientRect().left
    expect(Math.abs(plainStart - (starts[0] as number))).to.be.lessThan(1)
  })

  it('right-aligns every barline, so the closing line of a short last line is under the single line in the middle of the line above', async () => {
    for (const barline of ['single', 'double', 'final', 'repeat-end'] as const) {
      const el = await show([
        bar([[0, 'G']]),
        bar([[0, 'C']]),
        bar([[0, 'D']]),
        bar([[0, 'Em']]),
        bar([[0, 'A']], { barline }),
      ])
      const all = bars(el)
      // (the line after the first bar of the first line, in the middle of it, and the closing line of the one bar of the last line:
      // both at the same boundary, and both right-aligned to it)
      const middle = (all[0] as HTMLElement).querySelector('.bl.right') as HTMLElement
      const closing = (all[4] as HTMLElement).querySelector('.bl.right') as HTMLElement
      expect(
        Math.abs(middle.getBoundingClientRect().right - closing.getBoundingClientRect().right),
        barline
      ).to.be.lessThan(1)
    }
  })

  it('keeps the closing line of a full line flush with the right edge: the lines above it are too', async () => {
    const el = await show([bar([[0, 'G']]), bar([[0, 'C']]), bar([[0, 'D']]), bar([[0, 'Em']])])
    const all = bars(el)
    const last = all[3]
    const line = last.querySelector('.bl.right') as HTMLElement
    expect(
      Math.abs(last.getBoundingClientRect().right - line.getBoundingClientRect().right)
    ).to.be.lessThan(1)
  })

  it('puts the time signature close to the barline, and after the dots of a repeat sign where the bar opens one', async () => {
    const el = await show([
      bar([[0, 'C']], { meter: '4/4' }),
      bar([[0, 'G']], { meter: '3/4', beats: 3 }),
      bar([[0, 'D']], { meter: '4/4', repeatStart: true }),
    ])
    const sigLeft = (b: HTMLElement) =>
      (b.querySelector('.sig') as HTMLElement).getBoundingClientRect().left -
      b.getBoundingClientRect().left
    const [, plain, opens] = bars(el)
    expect(sigLeft(plain)).to.be.lessThan(12)
    // (the dots of a repeat sign are in the first 15 pixels)
    expect(sigLeft(opens)).to.be.greaterThan(15)
  })
})

describe('a grid that has not been measured', () => {
  it('has cells of eight chord heights, as many to a line as fit, in every medium: not none, which drew a gap where the chords were, and no rule of its own for paper', () => {
    const styles = (customElements.get('bar-grid') as unknown as { styles: unknown }).styles
    const css = [styles as { cssText: string }]
      .flat()
      .map(style => style.cssText)
      .join(' ')
    expect(css).to.match(/var\(--bar-columns,\s*auto-fill\)/)
    expect(css).to.match(/var\(--font-chords[^)]*\)\s*\*\s*8/)
    // (one rule for the screen and the paper: a second was what drifted from the first)
    expect(css).to.not.contain('@media print')
  })
})

describe('the layouts of the page and of a print’s paper', () => {
  const tick = () => new Promise(resolve => setTimeout(resolve, 20))
  const grid = (group?: string) => {
    const seen: { columns: number; cell: number }[] = []
    return {
      group,
      seen,
      setLayout: (layout: { columns: number; cell: number }) => seen.push(layout),
    }
  }

  it('lays each out on its own: the paper is measured at the width it prints at, and the page it is on does not change for it', async () => {
    const page = grid()
    const paper = grid('paper')
    reportSize(page, { needs: [96, 96], width: 800, longest: 8, sig: false })
    reportSize(paper, { needs: [96, 300], width: 300, longest: 8, sig: false })
    await tick()
    // (a page of 800 has four cells, and a column of paper of 300 has two: the narrower does not make the wider one narrow)
    expect(page.seen.at(-1)?.columns).to.equal(4)
    expect(paper.seen.at(-1)?.columns).to.equal(2)
    // (and a paper that is gone leaves the page's layout as it was)
    forgetGrid(paper)
    reportSize(page, { needs: [96, 96, 96], width: 800, longest: 8, sig: false })
    await tick()
    expect(page.seen.at(-1)?.columns).to.equal(4)
    forgetGrid(page)
  })
})

describe('the page’s layout, as the browser runs it', () => {
  it('fits a bar that needs no width as it is, and does not ask the grids that left before it was made', async () => {
    expect(fitOf(0, { columns: 4, scale: 1, cell: 100 }, 1)).to.equal(1)
    // (a grid that reported and left in the same tick: nothing is left to lay out, and nothing is asked)
    const left = { setLayout: () => expect.fail('a grid that left is not asked') }
    reportSize(left, { needs: [96], width: 800, longest: 4, sig: false })
    forgetGrid(left)
    await new Promise(resolve => setTimeout(resolve, 20))
  })

  it('does not lay the page out again for a grid that says what it said before', async () => {
    const asked: number[] = []
    const grid = { setLayout: () => asked.push(1) }
    const size = { needs: [96, 120], width: 800, longest: 4, sig: false }
    reportSize(grid, size)
    await new Promise(resolve => setTimeout(resolve, 20))
    const once = asked.length
    reportSize(grid, { ...size, needs: [...size.needs] })
    await new Promise(resolve => setTimeout(resolve, 20))
    expect(asked.length).to.equal(once)
    // (and does, for one that says something else)
    reportSize(grid, { ...size, needs: [96, 400] })
    await new Promise(resolve => setTimeout(resolve, 20))
    expect(asked.length).to.be.greaterThan(once)
    forgetGrid(grid)
  })
})
