/**
 * The ways the speed test draws a setlist (docs/SPEED_TEST.md). The same made-up songs, so that what
 * differs between two is the way of drawing them, and the difference says where the time goes:
 *
 * - `real`: as Chordless draws a setlist: a `song-display` for each song, a `song-section` for each
 *   section, a `chord-display` for each chord. Lit components, each with a shadow root of its own.
 * - `lyrics`: the same components, with the chords left off the songs: the cost of the chords.
 * - `light`: the real components, with each `song-section` in its song's shadow root and no shadow
 *   root of its own (one root a song, not one a section): what the sections' roots cost.
 * - `plain`: the same words and chords as ordinary elements, with the same sizes and layout, and no
 *   custom elements at all: the cost of the text itself, with none of the components'.
 */
import '../../components/song-display.ts'
import type { CSSResult } from 'lit'
import type { SongDisplay } from '../../components/song-display.ts'
import { SongSection } from '../../components/song-section.ts'
import type { ChartLine, ParsedChart } from '../data-types.ts'

export type VariantId = 'real' | 'lyrics' | 'light' | 'plain'

export interface Variant {
  id: VariantId
  /** Whether the songs it draws have their chords (the runner makes the songs, so that making them is not timed) */
  chords: boolean
  /** Put the songs in the stage */
  draw(stage: HTMLElement, charts: ParsedChart[]): void
}

function drawComponents(stage: HTMLElement, charts: ParsedChart[]): SongDisplay[] {
  const songs = document.createDocumentFragment()
  const made = charts.map((parsed, index) => {
    const song = document.createElement('song-display')
    song.songIndex = index
    song.parsed = parsed
    songs.append(song)
    return song
  })
  stage.append(songs)
  return made
}

let lightStyles: CSSStyleSheet | undefined

/**
 * song-section's styles for a section with no shadow root of its own, in its song's root: what
 * `:host` matched is the section element (all its `:host(...)` rules are a compound selector, such as
 * `:host([edit-mode])`)
 */
export function sectionStylesInLightDom(): CSSStyleSheet {
  if (lightStyles) return lightStyles
  const text = [SongSection.styles]
    .flat(Number.POSITIVE_INFINITY)
    .map(style => (style as CSSResult).cssText)
    .join('\n')
    .replace(/:host\(((?:[^()]|\([^()]*\))*)\)/g, 'song-section$1')
    .replace(/:host\b/g, 'song-section')
  lightStyles = new CSSStyleSheet()
  lightStyles.replaceSync(text)
  return lightStyles
}

/**
 * The real components, with the sections in their song's shadow root: the switch is on while the songs
 * make their sections (in their first render), and off again once they have
 */
function drawLight(stage: HTMLElement, charts: ParsedChart[]): void {
  SongSection.renderInLightDom = true
  const songs = drawComponents(stage, charts)
  for (const song of songs) {
    const root = song.shadowRoot
    if (root) root.adoptedStyleSheets = [...root.adoptedStyleSheets, sectionStylesInLightDom()]
  }
  void Promise.allSettled(songs.map(song => song.updateComplete)).then(() => {
    SongSection.renderInLightDom = false
  })
}

function element(tag: string, className: string, text?: string): HTMLElement {
  const made = document.createElement(tag)
  made.className = className
  if (text !== undefined) made.textContent = text
  return made
}

/** A line as the section draws it: a unit for each piece, which holds the chord over its words */
function plainLine(line: ChartLine): HTMLElement {
  const row = element('div', 'chord-line')
  const hasChords = line.segments.some(segment => segment.chord)
  for (const segment of line.segments) {
    const unit = element('span', 'chord-unit')
    const piece = element('span', 'chord-segment')
    if (hasChords) {
      const chord = element('span', segment.chord ? 'chord' : 'chord chord-empty')
      chord.append(element('span', 'chord-text', segment.chord || ' '))
      piece.append(chord)
    }
    piece.append(element('span', 'lyrics', segment.lyrics))
    unit.append(piece)
    row.append(unit)
  }
  return row
}

function drawPlain(stage: HTMLElement, charts: ParsedChart[]): void {
  const songs = document.createDocumentFragment()
  for (const chart of charts) {
    const song = element('div', 'plain-song')
    for (const section of chart.sections) {
      const block = element('div', 'plain-section')
      block.append(element('h3', 'section-title', section.label ?? ''))
      for (const line of section.lines) block.append(plainLine(line))
      song.append(block)
    }
    songs.append(song)
  }
  stage.append(songs)
}

/** The four, in the order they are timed */
export const VARIANTS: Variant[] = [
  { id: 'real', chords: true, draw: drawComponents },
  { id: 'lyrics', chords: false, draw: drawComponents },
  { id: 'light', chords: true, draw: drawLight },
  { id: 'plain', chords: true, draw: drawPlain },
]
