/**
 * A setlist page for the speed test's tests (docs/SPEED_TEST.md), as the run through a setlist sees one: what is taken
 * off the page after each test.
 */
import '../src/components/song-display.ts'
import { ChordProParser } from '../src/js/chart/parser.ts'

const made: HTMLElement[] = []
window.afterEach(() => {
  for (const root of made.splice(0)) root.remove()
})

/** A chart of a few sections, long enough to scroll */
export const chart = (title: string) =>
  new ChordProParser().parse(
    [`{title: ${title}}`, '{key: G}']
      .concat(
        ...['Verse 1', 'Chorus', 'Verse 2', 'Bridge'].map(label => [
          '',
          `{comment: ${label}}`,
          ...Array.from(
            { length: 6 },
            (_, line) => `[G]Line ${line} of ${label} [C]goes on [D]here`
          ),
        ])
      )
      .join('\n')
  )

/**
 * A setlist page as the run sees it: a row of songs that scrolls sideways, each song scrolling down, and the chart of
 * a song drawn when it is moved to (as the page draws the songs near the one in view). `missing` are songs with no chart;
 * `late`, a page that gets there a moment after it is asked.
 */
export function fakeSetlistPage(songs: number, { missing = [] as number[], late = false } = {}) {
  const root = document.createElement('div')
  root.style.cssText = 'height: 300px; width: 400px; overflow: hidden'
  document.body.append(root)
  made.push(root)
  const row = document.createElement('div')
  row.className = 'song-container'
  row.style.cssText =
    'display: flex; height: 100%; overflow-x: auto; overflow-y: hidden; position: relative'
  const place = (id: string) => {
    const section = document.createElement('div')
    section.id = id
    section.className = 'section'
    section.style.cssText = 'flex: 0 0 100%; height: 100%; overflow-y: auto'
    row.append(section)
    return section
  }
  place('overview')
  for (let index = 0; index < songs; index++) {
    const section = place(`song-${index}`)
    if (missing.includes(index)) continue
    const content = document.createElement('div')
    content.className = 'song-place'
    section.append(content)
  }
  root.append(row)
  const opened: number[] = []
  return {
    root,
    opened,
    page: {
      open(index: number) {
        opened.push(index)
        const section = root.querySelector<HTMLElement>(index < 0 ? '#overview' : `#song-${index}`)
        if (!section) return
        const draw = () => {
          const content = section.querySelector('.song-place')
          if (content && !content.querySelector('song-display')) {
            const display = document.createElement('song-display')
            display.parsed = chart(`Song ${index + 1}`)
            content.append(display)
          }
        }
        const slide = () => {
          row.scrollLeft = section.offsetLeft
        }
        // (late: the row slides there a moment after it is asked for, and the chart is drawn a moment after that)
        if (late) {
          setTimeout(slide, 30)
          setTimeout(draw, 60)
        } else {
          draw()
          slide()
        }
      },
      root: () => root,
    },
  }
}
