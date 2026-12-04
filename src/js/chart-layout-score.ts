/**
 * How closely one ChordPro reproduces the layout of another (`docs/DERIVED_CHARTS.md`, "The generator"): the lines of the first that the
 * second has exactly, where it ends its lines, whether it has its sections' names, and how many of its word pairs. Counts, so that the
 * scores of many songs add. Used to measure the generated chart against the SongSelect ChordPro; the app does not use it.
 */
import { indexChart } from './reconcile-chordpro.ts'

export interface LayoutScore {
  /** Lines of the first chart, and how many of them the second has exactly (the same words, in a line) */
  lines: number
  linesExact: number
  /** Places the first chart ends a line, the second's, and how many are the same place */
  breaksWanted: number
  breaksMade: number
  breaksRight: number
  /** Sections of the first chart that have words, and how many have their name in the second */
  sections: number
  sectionsNamed: number
  /** Pairs of neighbouring words in a line of the first chart, and how many the second has in a line */
  pairs: number
  pairsFound: number
}

/** The line of a chart as its words (letters only), the pairs of words in lines, and the places a line ends */
function shapeOf(chordpro: string) {
  const chart = indexChart(chordpro)
  return {
    chart,
    lines: chart.sections.flatMap(s => s.lines.map(line => line.map(w => w.key).join(' '))),
  }
}

/** How much of `authored`'s layout `generated` reproduces */
export function layoutScore(authored: string, generated: string): LayoutScore {
  const want = shapeOf(authored)
  const have = shapeOf(generated)
  const haveLines = new Set(have.lines)
  const names = new Set(have.chart.sections.map(s => s.label))
  const sections = want.chart.sections.filter(s => s.lines.length)
  let breaksRight = 0
  for (const pair of have.chart.lineEnds) if (want.chart.lineEnds.has(pair)) breaksRight++
  let pairsFound = 0
  for (const pair of want.chart.insideLines) if (have.chart.insideLines.has(pair)) pairsFound++
  return {
    lines: want.lines.length,
    linesExact: want.lines.filter(line => haveLines.has(line)).length,
    breaksWanted: want.chart.lineEnds.size,
    breaksMade: have.chart.lineEnds.size,
    breaksRight,
    sections: sections.length,
    sectionsNamed: sections.filter(s => names.has(s.label)).length,
    pairs: want.chart.insideLines.size,
    pairsFound,
  }
}

/** The scores of many songs as one */
export function sumScores(scores: LayoutScore[]): LayoutScore {
  const total: LayoutScore = {
    lines: 0,
    linesExact: 0,
    breaksWanted: 0,
    breaksMade: 0,
    breaksRight: 0,
    sections: 0,
    sectionsNamed: 0,
    pairs: 0,
    pairsFound: 0,
  }
  for (const score of scores)
    for (const key of Object.keys(total) as (keyof LayoutScore)[]) total[key] += score[key]
  return total
}

const percent = (part: number, whole: number) =>
  whole ? `${((part / whole) * 100).toFixed(1)}%` : '-'

/** A score in a line of words: the shares, and the F-score of where lines end */
export function describeScore(score: LayoutScore): string {
  const precision = score.breaksMade ? score.breaksRight / score.breaksMade : 0
  const recall = score.breaksWanted ? score.breaksRight / score.breaksWanted : 0
  const f = precision + recall ? (2 * precision * recall) / (precision + recall) : 0
  return [
    `lines exactly ${percent(score.linesExact, score.lines)}`,
    `line ends F1 ${f.toFixed(3)}`,
    `section names ${percent(score.sectionsNamed, score.sections)}`,
    `word pairs ${percent(score.pairsFound, score.pairs)}`,
  ].join(' | ')
}
