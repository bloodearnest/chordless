import { readdirSync, readFileSync } from 'node:fs'
const R = '/home/wavy/chordless/.claude/worktrees/bridge-cse_01QwBWsM2iwhYhMaCh8qsDQm'
const { readScorePdf } = await import(`${R}/src/js/score-pdfjs.ts`)
const { deriveChordPro } = await import(`${R}/src/js/derive-tmp.ts`)
const { ChordProParser } = await import(`${R}/src/js/parser.ts`)
const dir = '/home/wavy/chordless/export'
const files = readdirSync(dir)
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '')
/** the line ends of a chart as "last next" word pairs, within a section */
function breaks(text: string): Set<string> {
  const out = new Set<string>()
  const chart = new ChordProParser().parse(text)
  for (const sec of chart.sections as any[]) {
    const lines: string[][] = []
    for (const line of sec.lines) {
      const t = line.segments.map((g: any) => g.lyrics).join('')
      if (/alt(ernate|\.)?\s*lyrics/i.test(t)) continue
      const ws = t.replace(/\s-\s/g, '').split(/\s+/).map(norm).filter(Boolean)
      if (ws.length) lines.push(ws)
    }
    for (let i = 0; i + 1 < lines.length; i++) out.add(`${lines[i]![lines[i]!.length - 1]} ${lines[i + 1]![0]}`)
  }
  return out
}
const songs: { chart: Set<string>; score: any }[] = []
for (const f of files.filter(f => f.endsWith('.cho'))) {
  const id = f.split('-')[0]!
  const pdf = files.find(x => x.startsWith(`${id}-lead-`)); if (!pdf) continue
  const b = readFileSync(`${dir}/${pdf}`)
  const score = await readScorePdf(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)).catch(() => null)
  if (!score) continue
  songs.push({ chart: breaks(readFileSync(`${dir}/${f}`, 'utf8')), score })
}
console.log('songs', songs.length)
const grid: any[] = [{ most: 10, coef: 2, c2: 0, odd: 0, note: 'no preference for 2/4/8 bars' }, { most: 10, coef: 2, c2: 0, odd: 2, note: 'chosen' }, { most: 10, coef: 2, c2: 0, odd: 6, note: 'strong 2/4/8' }]
const rows: string[] = []
for (const P of grid) {
  ;(globalThis as any).__P = P
  let tp = 0, gen = 0, ref = 0
  for (const s of songs) {
    const g = breaks(deriveChordPro(s.score))
    for (const x of g) if (s.chart.has(x)) tp++
    gen += g.size; ref += s.chart.size
  }
  const p = tp / gen, r = tp / ref
  rows.push(`${JSON.stringify(P)} precision ${p.toFixed(3)} recall ${r.toFixed(3)} F1 ${(2 * p * r / (p + r)).toFixed(3)} lines ${gen} (authored ${ref})`)
}
console.log(rows.join('\n'))
