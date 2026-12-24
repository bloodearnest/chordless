import type {
  ChartLine,
  ChartMetadata,
  ChartSection,
  ChartSegment,
  ParsedChart,
} from './data-types.ts'
import { type PartOfSheet, placesOf, readPart } from './section-place.ts'
import {
  DEFAULT_NASHVILLE_MINOR,
  type NashvilleMinor,
  normalizeSongChordsToStandard,
} from './transpose.ts'

// Custom ChordPro parser for SongSelect format files

/** A line that is nothing but two or more directives */
const ALL_DIRECTIVES = /^(?:\{[^{}]*\}\s*){2,}$/

/** `{x_chordless_chords_only: yes}` after a section's label: its words are not the song's (`ChartSection.chordsOnly`) */
export const CHORDS_ONLY = 'x_chordless_chords_only'

/**
 * `{x_chordless_part: 9/2}` after a section's label: the part of the lead sheet it was made from, as the bar its box starts at and the
 * row of words under it, both counted from 1 (`sheet-chart.ts`). It says what is kept for the section by (`section-place.ts`)
 */
export const SHEET_PART = 'x_chordless_part'

export class ChordProParser {
  /** @param minor where the Nashville numbers of a minor key count from, when the chart is written in them */
  parse(content: string, minor: NashvilleMinor = DEFAULT_NASHVILLE_MINOR): ParsedChart {
    // (any line end: Windows, Unix, and the \r of an old Mac)
    const lines = content.split(/\r\n?|\n/)
    const metadata: ChartMetadata = {}
    const sections: ChartSection[] = []
    let currentSection: ChartSection | null = null
    /** The part of a lead sheet each section says it was made from */
    const parts = new Map<ChartSection, PartOfSheet | null>()
    let inTrailer = false
    const trailerLines: string[] = []
    // (the key a `{keychange}` has moved the song to, for the sections from there on)
    let key: string | null = null

    for (let line of lines) {
      line = line.trim()

      // Check if we've hit the CCLI trailer
      if (line.startsWith('CCLI Song #')) {
        inTrailer = true
        const match = line.match(/CCLI Song # (\d+)/)
        if (match) {
          metadata.ccliSongNumber = match[1]
        }
        trailerLines.push(line)
        continue
      }

      // Collect trailer lines
      if (inTrailer) {
        if (line) {
          trailerLines.push(line)
        }
        continue
      }

      // A line of two or more directives is each of them: `{keychange: F#}{comment: Verse 3}`, `{comment: Chorus 2} {keychange: D}`
      const directives = ALL_DIRECTIVES.test(line)
        ? [...line.matchAll(/\{([^{}]*)\}/g)].map(match => match[1] as string)
        : null

      // A section's label may be followed by a note on the same line:
      // {comment: Chorus} (first time a cappella)
      const labelWithNote = directives ? null : line.match(/^\{comment:([^}]*)\}\s*(\S.*)$/)
      if (labelWithNote) {
        if (currentSection) {
          sections.push(currentSection)
        }
        currentSection = {
          type: 'section',
          label: labelWithNote[1].trim(),
          note: labelWithNote[2].trim(),
          lines: [],
          ...(key ? { key } : {}),
        }
        continue
      }

      // Parse metadata directives
      if (directives || (line.startsWith('{') && line.endsWith('}'))) {
        for (const directive of directives ?? [line.slice(1, -1)]) {
          const colonIndex = directive.indexOf(':')
          if (colonIndex <= 0) continue
          const name = directive.slice(0, colonIndex).trim()
          const value = directive.slice(colonIndex + 1).trim()

          if (name === 'comment') {
            // Start a new section
            if (currentSection) {
              sections.push(currentSection)
            }
            currentSection = {
              type: 'section',
              label: value,
              lines: [],
              ...(key ? { key } : {}),
            }
            continue
          }
          if (name === CHORDS_ONLY) {
            // (said of its section, not of the song)
            if (currentSection && value === 'yes') currentSection.chordsOnly = true
            continue
          }
          if (name === SHEET_PART) {
            if (currentSection) parts.set(currentSection, readPart(value))
            continue
          }
          metadata[name] = value
          if (name === 'keychange' && value) {
            // (the key of the sections from here on; and of this one, if it has no lines yet: a change on or after its label)
            key = value
            if (currentSection && !currentSection.lines.length) currentSection.key = value
          }
        }
        continue
      }

      // Skip empty lines
      if (!line) {
        continue
      }

      // Parse chord/lyric lines
      if (!currentSection) {
        currentSection = {
          type: 'section',
          label: null,
          lines: [],
          ...(key ? { key } : {}),
        }
      }

      // (a line with nothing in it, such as an empty chord "[]", is no line)
      const parsedLine = this.parseLine(line)
      if (parsedLine.segments.length) currentSection.lines.push(parsedLine)
    }

    // Add final section (one with no lines too, as one before it is: a label a person typed is kept)
    if (currentSection) {
      sections.push(currentSection)
    }

    const places = placesOf(sections.map(section => parts.get(section)))
    for (const [i, section] of sections.entries()) if (places[i] !== i) section.place = places[i]

    // Add trailer to metadata
    if (trailerLines.length > 0) {
      metadata.ccliTrailer = trailerLines.join('\n')
    }

    const parsed: ParsedChart = { metadata, sections }
    if (parsed.metadata.key) {
      normalizeSongChordsToStandard(parsed, parsed.metadata.key, minor)
    }
    return parsed
  }

  parseLine(line: string): ChartLine {
    const segments: ChartSegment[] = []
    let currentChord = ''
    let currentLyrics = ''
    let inChord = false
    let i = 0
    // A [ that is not closed (the line ends, or another [ comes) is words, not a chord: the words of the segment before it go on
    const notAChord = () => {
      const before = segments.pop()
      currentLyrics = `${before?.lyrics ?? ''}[${currentChord}`
      currentChord = before?.chord ?? ''
    }

    while (i < line.length) {
      if (line[i] === '[') {
        if (inChord) notAChord()
        // Save any accumulated lyrics with the previous chord
        if (currentChord || currentLyrics) {
          // Collapse multiple spaces in lyrics to single space
          const collapsedLyrics = currentLyrics.replace(/ {2,}/g, ' ')
          segments.push({ chord: currentChord, lyrics: collapsedLyrics })
          currentChord = ''
          currentLyrics = ''
        }
        inChord = true
        i++
      } else if (line[i] === ']' && inChord) {
        inChord = false
        i++
      } else if (inChord) {
        currentChord += line[i]
        i++
      } else {
        currentLyrics += line[i]
        i++
      }
    }

    if (inChord) notAChord()

    // Add final segment
    if (currentChord || currentLyrics) {
      // Collapse multiple spaces in lyrics to single space
      const collapsedLyrics = currentLyrics.replace(/ {2,}/g, ' ')
      segments.push({ chord: currentChord, lyrics: collapsedLyrics })
    }

    return { segments }
  }
}
