/**
 * The lines that are in one text and not in the other, in the order they are in: for the page that asks which of two versions of
 * a chart to use (docs/SONG_CLASH.md), which shows what is different and not the two whole charts. Blank lines say nothing and
 * are left out. A line that moved is not different; one that was changed is a line gone from one and a line new in the other.
 */
export interface LineDifferences {
  onlyInFirst: string[]
  onlyInSecond: string[]
}

/** Past this many lines the longest common subsequence is not worked out (it takes the product of the two lengths) */
const MOST_LINES = 3000

export function lineDifferences(first: string, second: string): LineDifferences {
  const lines = (text: string) =>
    text
      .split('\n')
      .map(line => line.trimEnd())
      .filter(line => line.trim() !== '')
  const a = lines(first)
  const b = lines(second)
  if (a.length > MOST_LINES || b.length > MOST_LINES) return byCount(a, b)

  // The longest common subsequence: what is neither in it, on either side, is what is different
  const widths = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0))
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = b.length - 1; j >= 0; j--)
      widths[i][j] =
        a[i] === b[j] ? widths[i + 1][j + 1] + 1 : Math.max(widths[i + 1][j], widths[i][j + 1])
  const onlyInFirst: string[] = []
  const onlyInSecond: string[] = []
  let i = 0
  let j = 0
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      i++
      j++
    } else if (widths[i + 1][j] >= widths[i][j + 1]) onlyInFirst.push(a[i++])
    else onlyInSecond.push(b[j++])
  }
  while (i < a.length) onlyInFirst.push(a[i++])
  while (j < b.length) onlyInSecond.push(b[j++])
  return { onlyInFirst, onlyInSecond }
}

/** For a text too long to compare in order: a line is different if the other has it fewer times */
function byCount(a: string[], b: string[]): LineDifferences {
  const left = new Map<string, number>()
  for (const line of b) left.set(line, (left.get(line) ?? 0) + 1)
  const onlyInFirst = a.filter(line => {
    const have = left.get(line) ?? 0
    if (have) left.set(line, have - 1)
    return !have
  })
  const right = new Map<string, number>()
  for (const line of a) right.set(line, (right.get(line) ?? 0) + 1)
  const onlyInSecond = b.filter(line => {
    const have = right.get(line) ?? 0
    if (have) right.set(line, have - 1)
    return !have
  })
  return { onlyInFirst, onlyInSecond }
}
