/**
 * A song as the Worker is sent it to draw (`POST /api/v2/print/pdf`, docs/PRINTING.md). Its fields keep the names they had when the first
 * version of it was released: a page that was opened before an update sends them to the Worker that came after it, and the other way round.
 * There `annotations` is what is written on the chart (the app's cues), and `cues` the bars its parts are drawn in.
 */
import type { PrintSong } from '../../components/setlist-print.ts'
import type { BarCue, ChartCues, LineCue } from '../cues/shown.ts'

type Sent<T extends { cue: unknown }> = Omit<T, 'cue'> & { annotation: T['cue'] }

interface SentCues {
  sections: {
    title: ChartCues['sections'][number]['title']
    lines: Sent<LineCue>[]
    bars: Sent<BarCue>[]
  }[]
  song: ChartCues['song']
}

export type SentPrintSong = Omit<PrintSong, 'cues' | 'bars'> & {
  annotations: SentCues | null
  cues: PrintSong['bars']
}

export function toSentSong({ cues, bars, ...song }: PrintSong): SentPrintSong {
  return {
    ...song,
    annotations: cues && {
      song: cues.song,
      sections: cues.sections.map(({ title, lines, bars }) => ({
        title,
        lines: lines.map(({ line, cue }) => ({ line, annotation: cue })),
        bars: bars.map(({ bar, cue }) => ({ bar, annotation: cue })),
      })),
    },
    cues: bars,
  }
}

export function fromSentSong({ annotations, cues, ...song }: SentPrintSong): PrintSong {
  return {
    ...song,
    cues: annotations && {
      song: annotations.song,
      sections: annotations.sections.map(({ title, lines, bars }) => ({
        title,
        lines: lines.map(({ line, annotation }) => ({ line, cue: annotation })),
        bars: bars.map(({ bar, annotation }) => ({ bar, cue: annotation })),
      })),
    },
    bars: cues,
  }
}
