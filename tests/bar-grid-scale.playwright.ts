// The bar grid's lines and the room round its chords scale with the size of the chords (docs/JAZZ_CHARTS.md, docs/PRINTING.md): the same
// artwork on a screen and on paper, whatever the chord size. They were fixed sizes in pixels, for a screen: on paper, where the
// chords are smaller (11pt, 9.5pt in two columns), a repeat sign was printed over the first chord, and a bar and its barlines were twice as tall as
// the chords. So this does not look at one bug: it looks at the sizes, over the media and the chord sizes there are.
import { expect, test } from './fixtures.ts'

/** The chord sizes there are, in pixels: the screen's default (1.2rem), a print's (11pt), and the print in two columns (9.5pt) */
const CHORD_SIZES = [19.2, (11 * 96) / 72, (9.5 * 96) / 72]

/** What a bar is made of, as a share of the chord size, at the screen's default: what the screen has always looked like */
const SHARES = {
  /** The room at the side of a bar, for a barline or a repeat sign */
  room: 18.24 / 19.2,
  /** The box a barline is drawn in */
  line: 22 / 19.2,
  /** A bar's height: 1.333 of the chords, and the padding above and below (0.125 each) */
  height: (1.333 + 0.25) * 1,
}

for (const media of ['screen', 'print'] as const) {
  for (const size of CHORD_SIZES) {
    test(`a bar's lines and room are in step with the chords, on ${media}, at ${size.toFixed(1)}px`, async ({
      page,
      browserName,
    }) => {
      test.skip(browserName !== 'chromium')
      await page.goto('/print.html')
      await page.emulateMedia({ media })
      const sizes = await page.evaluate(async chords => {
        const bar = (measure: number, text: string, over: object = {}) => ({
          measure,
          chords: [{ beat: 0, text, how: 'exact' }],
          beats: 4,
          beatType: 4,
          meter: '4/4',
          barline: 'single',
          repeatStart: false,
          ending: null,
          section: null,
          ...over,
        })
        const host = document.createElement('div')
        host.style.cssText = `--font-chords: ${chords}px; width: 640px; background: #fff; color: #000`
        const grid = document.createElement('bar-grid') as HTMLElement & { bars: unknown[] }
        grid.bars = [
          bar(0, 'Cmaj7', { repeatStart: true }),
          bar(1, 'Dm7'),
          bar(2, 'G7', { barline: 'double' }),
          bar(3, 'C', { barline: 'repeat-end' }),
        ]
        host.append(grid)
        document.body.append(host)
        // (it measures its chords once they are drawn, and draws again at the layout it chose: a few frames)
        await new Promise(done => setTimeout(done, 600))
        const root = grid.shadowRoot as ShadowRoot
        const first = root.querySelector('.bar') as HTMLElement
        const line = root.querySelector('.bl') as HTMLElement
        const chord = first.querySelector('chord-display') as HTMLElement
        const overflow = [...root.querySelectorAll('.bar')].flatMap(each => {
          const box = each.getBoundingClientRect()
          return [...each.querySelectorAll('chord-display')]
            .filter(c => {
              const at = c.getBoundingClientRect()
              return at.right > box.right + 0.5 || at.left < box.left - 0.5
            })
            .map(c => c.textContent ?? '')
        })
        const result = {
          room: Number.parseFloat(getComputedStyle(first).paddingLeft),
          line: line.getBoundingClientRect().width,
          bar: first.getBoundingClientRect().height,
          chord: chord.getBoundingClientRect().height,
          overflow,
        }
        host.remove()
        return result
      }, size)
      // (to within a few per cent: the room is a share of the chords' size, and a pixel is rounded)
      expect(sizes.room / size).toBeCloseTo(SHARES.room, 1)
      expect(sizes.line / size).toBeCloseTo(SHARES.line, 1)
      expect(sizes.bar / size).toBeCloseTo(SHARES.height, 1)
      // ...and nothing runs into a line
      expect(sizes.overflow).toEqual([])
      // ...and the bar is about as tall as its chord, not twice
      expect(sizes.bar).toBeLessThanOrEqual(sizes.chord * 1.7)
    })
  }
}
