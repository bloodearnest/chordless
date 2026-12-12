import type {
  ChartLine,
  ChartMetadata,
  ChartSection,
  ChartSegment,
  ParsedChart,
} from './data-types.ts'
import {
  DEFAULT_NASHVILLE_MINOR,
  type NashvilleMinor,
  normalizeSongChordsToStandard,
} from './transpose.ts'

// Custom ChordPro parser for SongSelect format files

export class ChordProParser {
  /** @param minor where the Nashville numbers of a minor key count from, when the chart is written in them */
  parse(content: string, minor: NashvilleMinor = DEFAULT_NASHVILLE_MINOR): ParsedChart {
    // (any line end: Windows, Unix, and the \r of an old Mac)
    const lines = content.split(/\r\n?|\n/)
    const metadata: ChartMetadata = {}
    const sections: ChartSection[] = []
    let currentSection: ChartSection | null = null
    let inTrailer = false
    const trailerLines: string[] = []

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

      // A section's label may be followed by a note on the same line:
      // {comment: Chorus} (first time a cappella)
      const labelWithNote = line.match(/^\{comment:([^}]*)\}\s*(\S.*)$/)
      if (labelWithNote) {
        if (currentSection) {
          sections.push(currentSection)
        }
        currentSection = {
          type: 'section',
          label: labelWithNote[1].trim(),
          note: labelWithNote[2].trim(),
          lines: [],
        }
        continue
      }

      // Parse metadata directives
      if (line.startsWith('{') && line.endsWith('}')) {
        const directive = line.slice(1, -1)
        const colonIndex = directive.indexOf(':')

        if (colonIndex > 0) {
          const key = directive.slice(0, colonIndex).trim()
          const value = directive.slice(colonIndex + 1).trim()

          if (key === 'comment') {
            // Start a new section
            if (currentSection) {
              sections.push(currentSection)
            }
            currentSection = {
              type: 'section',
              label: value,
              lines: [],
            }
          } else {
            metadata[key] = value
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
