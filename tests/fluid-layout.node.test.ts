/**
 * The fluid layout rule (CLAUDE.md, "UI is fluid"): nothing is laid out by a number made for one screen, and every page is
 * tested on a phone. A route that is added has to be in tests/mobile-pages.ts (which tests/mobile-layout.playwright.ts
 * visits at the sizes of a phone, opening every dialog on it), and a width that cannot fit the narrowest phone is refused.
 */
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { ROUTE_NAMES } from '../src/js/router.ts'
import { MOBILE_PAGES, MOBILE_VIEWPORTS } from './mobile-pages.ts'

test('every route is visited by the mobile layout test, or says why it cannot be', () => {
  const missing = ROUTE_NAMES.filter(name => !(name in MOBILE_PAGES))
  assert.deepEqual(
    missing,
    [],
    `Add ${missing.join(', ')} to tests/mobile-pages.ts: a new page is tested on a phone`
  )
  for (const [name, page] of Object.entries(MOBILE_PAGES))
    if (typeof page !== 'string')
      assert.ok(page.exempt.length > 20, `${name}: say why it cannot be visited`)
})

test('the test holds to the narrowest phone, and to the smallest that runs iOS 17', () => {
  const widths = MOBILE_VIEWPORTS.map(viewport => viewport.width)
  assert.ok(Math.min(...widths) <= 320)
  assert.ok(MOBILE_VIEWPORTS.some(({ width, height }) => width <= 375 && height <= 667))
})

/** The widest a fixed width may be: a dialog on a 320px phone has about 220px for what is in it */
const MAX_FIXED_PX = 240
const REM_PX = 16

/** Fixed widths that are wider than that, and are right: they say why, and what keeps them on a screen */
const ALLOWED: Record<string, string> = {
  'src/components/nav-menu.ts: min-width: 250px':
    'a menu, capped by max-width: 90vw below it, so it is never wider than the screen',
  'src/components/song-settings-popover.ts: min-width: 250px':
    'a popover, capped by max-width: 90vw below it, so it is never wider than the screen',
  'src/css/style.css: min-width: 250px':
    'the nav menu’s popover: 250px fits the narrowest phone (320px), and nav-menu.ts caps it with max-width: 90vw',
}

function filesUnder(dir: string, extensions: string[]): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap(entry =>
    entry.isDirectory()
      ? filesUnder(join(dir, entry.name), extensions)
      : extensions.some(extension => entry.name.endsWith(extension))
        ? [join(dir, entry.name)]
        : []
  )
}

/** `width: 40rem`, as pixels, if it is a fixed size (a number of px, rem or em: not a percentage, a function or a keyword) */
function pixels(value: string): number | null {
  const match = /^([\d.]+)(px|rem|em)$/.exec(value.trim())
  if (!match) return null
  return Number(match[1]) * (match[2] === 'px' ? 1 : REM_PX)
}

/** What a fixed layout looks like in the app's styles: a width, a minimum width or a basis that is too wide for a phone */
export function fixedWidths(source: string): string[] {
  const found: string[] = []
  for (const line of source.split('\n')) {
    // (a media query's `(min-width: 48rem)` is a condition, not a width)
    if (/@media|@container|@supports/.test(line)) continue
    for (const match of line.matchAll(/(?<![-\w])(min-width|width|flex-basis)\s*:\s*([^;}]+)/g)) {
      const px = pixels(match[2])
      if (px !== null && px >= MAX_FIXED_PX) found.push(`${match[1]}: ${match[2].trim()}`)
    }
    // (a column of a grid: a fixed track too wide, outside the functions that give way, minmax(), min(), clamp())
    const columns = /grid-template-columns\s*:\s*([^;}]+)/.exec(line)
    if (columns) {
      let tracks = columns[1]
      for (let previous = ''; previous !== tracks; ) {
        previous = tracks
        tracks = tracks.replace(/[\w-]+\([^()]*\)/g, ' ')
      }
      for (const track of tracks.split(/\s+/)) {
        const px = pixels(track)
        if (px !== null && px >= MAX_FIXED_PX) found.push(`grid-template-columns: ${track}`)
      }
    }
  }
  return found
}

test('no width is fixed wider than a phone, unless it says what keeps it on the screen', () => {
  const used = new Set<string>()
  const refused: string[] = []
  const root = join(import.meta.dirname, '..')
  for (const file of [
    ...filesUnder(join(root, 'src/components'), ['.ts']),
    ...filesUnder(join(root, 'src/css'), ['.css']),
    ...filesUnder(join(root, 'src/js/views'), ['.ts']),
  ]) {
    const name = file.slice(root.length + 1)
    for (const width of fixedWidths(readFileSync(file, 'utf8'))) {
      const key = `${name}: ${width}`
      if (key in ALLOWED) used.add(key)
      else refused.push(key)
    }
  }
  assert.deepEqual(
    refused,
    [],
    'A fixed width this wide does not fit a 320px phone: use max-width, min(), minmax(0, 1fr) or let it wrap (CLAUDE.md, "UI is fluid"), or say in ALLOWED what keeps it on the screen'
  )
  assert.deepEqual(
    Object.keys(ALLOWED).filter(key => !used.has(key)),
    [],
    'These are no longer in the styles: take them out of ALLOWED'
  )
})

test('what counts as a fixed width, and what does not', () => {
  assert.deepEqual(fixedWidths('width: 300px; min-width: 20rem; flex-basis: 15rem'), [
    'width: 300px',
    'min-width: 20rem',
    'flex-basis: 15rem',
  ])
  // (small controls, caps, fluid sizes, media queries and functions that give way)
  assert.deepEqual(
    fixedWidths('width: 2.5rem; max-width: 900px; width: 100%; width: min(400px, 90%)'),
    []
  )
  assert.deepEqual(fixedWidths('@media (min-width: 48rem) { :host { padding: 1rem } }'), [])
  assert.deepEqual(fixedWidths('grid-template-columns: repeat(auto-fit, minmax(300px, 1fr))'), [])
  assert.deepEqual(fixedWidths('grid-template-columns: 1fr 400px'), [
    'grid-template-columns: 400px',
  ])
})
