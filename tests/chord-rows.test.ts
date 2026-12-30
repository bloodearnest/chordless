import { expect, fixture, html } from '@open-wc/testing'
import '../src/components/song-section.ts'
import type { SongSection } from '../src/components/song-section.ts'
import { NO_CHORDS } from '../src/js/chart/chord-rows.ts'

const { describe, it } = window

const frames = async (n = 4) => {
  for (let i = 0; i < n; i++) await new Promise(done => requestAnimationFrame(() => done(null)))
}

/** A long lyric, in a column too narrow for it, with a chord on the words given */
async function wrapped(chords: Record<number, string>): Promise<HTMLElement[][]> {
  const section = await fixture<SongSection>(
    html`<song-section style="display: block; width: 190px; --font-lyrics: 14px; --font-chords: 14px"></song-section>`
  )
  section.label = 'Verse'
  const words = 'You give life You are love You bring light to the darkness'.split(' ')
  section.lines = [
    { segments: words.map((word, i) => ({ chord: chords[i] ?? '', lyrics: `${word} ` })) },
  ]
  await section.updateComplete
  await frames()
  const units = [...(section.shadowRoot as ShadowRoot).querySelectorAll<HTMLElement>('.chord-unit')]
  // (the words on one line of text: their bottoms are level)
  const rows = new Map<number, HTMLElement[]>()
  for (const unit of units) {
    const bottom = Math.round(unit.getBoundingClientRect().bottom)
    rows.set(bottom, [...(rows.get(bottom) ?? []), unit])
  }
  return [...rows.entries()].sort(([a], [b]) => a - b).map(([, row]) => row)
}

describe('a long line of words and chords, set over several lines', () => {
  it('has no blank row for chords above the end of the lyric that has none over it', async () => {
    const rows = await wrapped({ 0: 'A' })
    expect(rows.length).to.be.greaterThan(1)
    // (the line with the chord keeps its place for chords, and the lines after it, which have none, do not)
    for (const unit of rows[0]) expect(unit.classList.contains(NO_CHORDS)).to.equal(false)
    for (const row of rows.slice(1))
      for (const unit of row) {
        expect(unit.classList.contains(NO_CHORDS)).to.equal(true)
        const place = unit.querySelector('.chord-empty') as HTMLElement
        expect(getComputedStyle(place).display).to.equal('none')
      }
  })

  it('keeps the places of the words beside a chord, on a line that has one', async () => {
    const rows = await wrapped({ 0: 'A', 11: 'E' })
    const last = rows[rows.length - 1]
    expect(last.some(unit => unit.querySelector('.chord:not(.chord-empty)'))).to.equal(true)
    for (const unit of last) expect(unit.classList.contains(NO_CHORDS)).to.equal(false)
  })

  it('is as tall as the lines of words it has, and a row of chords more for each that has chords', async () => {
    const none = await fixture<SongSection>(
      html`<song-section style="display: block; width: 190px; --font-lyrics: 14px; --font-chords: 14px"></song-section>`
    )
    none.label = 'Verse'
    const words = 'You give life You are love You bring light to the darkness'.split(' ')
    none.lines = [
      { segments: words.map((word, i) => ({ chord: i === 0 ? 'A' : '', lyrics: `${word} ` })) },
    ]
    await none.updateComplete
    await frames()
    const line = (none.shadowRoot as ShadowRoot).querySelector('.chord-line') as HTMLElement
    const collapsed = line.getBoundingClientRect().height
    // (the same line with the empty places given back: what it was)
    for (const unit of line.querySelectorAll('.chord-unit')) unit.classList.remove(NO_CHORDS)
    const before = line.getBoundingClientRect().height
    expect(collapsed).to.be.lessThan(before)
  })
})

describe('a section that is moved in the page', () => {
  it('still looks at its lines when they are at another width: a song is put in another order, and then the screen is turned', async () => {
    const column = await fixture<HTMLElement>(
      html`<div style="width: 1500px; --font-lyrics: 14px; --font-chords: 14px"><song-section style="display: block"></song-section><p></p></div>`
    )
    const section = column.querySelector('song-section') as SongSection
    section.label = 'Verse'
    const words = 'You give life You are love You bring light to the darkness'.split(' ')
    section.lines = [
      { segments: words.map((word, i) => ({ chord: i === 0 ? 'A' : '', lyrics: `${word} ` })) },
    ]
    await section.updateComplete
    await frames()
    const collapsed = () => section.shadowRoot?.querySelectorAll(`.${NO_CHORDS}`).length
    expect(collapsed()).to.equal(0)
    column.append(section)
    await frames()
    column.style.width = '190px'
    await frames()
    expect(collapsed()).to.be.greaterThan(0)
  })
})

describe('a line of chords with its lyrics hidden', () => {
  it('keeps each chord clear of the next, as wide as the chord is', async () => {
    const section = await fixture<SongSection>(
      html`<song-section style="display: block; width: 360px; --font-lyrics: 18px; --font-chords: 18px"></song-section>`
    )
    section.label = 'Pre-Chorus'
    section.hideMode = 'lyrics'
    section.lines = [
      {
        segments: [
          { chord: 'Csus', lyrics: 'All ' },
          { chord: '', lyrics: 'hail King ' },
          { chord: 'C/E', lyrics: 'All ' },
          { chord: '', lyrics: 'hail King ' },
          { chord: 'Am7', lyrics: 'All ' },
        ],
      },
    ]
    await section.updateComplete
    await frames()
    const chords = [
      ...(section.shadowRoot as ShadowRoot).querySelectorAll<HTMLElement>(
        '.chord:not(.chord-empty) .chord-text'
      ),
    ].map(chord => chord.getBoundingClientRect())
    expect(chords.length).to.equal(3)
    let compared = 0
    // (on one line, each starts at or after where the one before ends)
    for (let i = 1; i < chords.length; i++) {
      if (Math.abs(chords[i].top - chords[i - 1].top) < 2) {
        compared++
        expect(chords[i].left).to.be.at.least(chords[i - 1].right - 0.5)
      }
    }
    expect(compared, 'pairs on the same row').to.be.greaterThan(0)
  })
})
