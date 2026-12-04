import { readdirSync, readFileSync } from 'node:fs'
const R = '/home/wavy/chordless/.claude/worktrees/bridge-cse_01QwBWsM2iwhYhMaCh8qsDQm'
const { partsOf } = await import(`${R}/src/js/chart-diff.ts`)
const dir = '/home/wavy/chordless/export'
const fix = (w: string) => w.replace(/^evr/, 'ever').replace(/^heavn/, 'heaven').replace(/^evn$/, 'even').replace(/^ovr/, 'over').replace(/^nevr/, 'never')
const pairs = (t: string) => { const s = new Set<string>(); for (const p of partsOf(t)) p.words.slice(1).forEach((w: any, i: number) => s.add(fix(p.words[i].w) + ' ' + fix(w.w))); return s }
for (const gdir of [process.argv[2]!, process.argv[3]!]) {
  const res: [string, number][] = []
  for (const f of readdirSync(dir).filter(f => f.endsWith('.cho'))) {
    const id = f.split('-')[0]!
    let g; try { g = readFileSync(`${gdir}/${id}.cho`, 'utf8') } catch { continue }
    const a = pairs(readFileSync(`${dir}/${f}`, 'utf8')), b = pairs(g)
    let hit = 0; for (const x of a) if (b.has(x)) hit++
    res.push([f, a.size ? hit / a.size : 1])
  }
  const c = (lo: number, hi: number) => res.filter(r => r[1] >= lo && r[1] < hi).length
  console.log(gdir, res.length, '>=95%:', c(0.95, 2), '90-95:', c(0.9, 0.95), '80-90:', c(0.8, 0.9), '<80:', c(0, 0.8), 'mean', (res.reduce((s, r) => s + r[1], 0) / res.length).toFixed(3))
  if (gdir === process.argv[3]) console.log('worst', res.sort((x, y) => x[1] - y[1]).slice(0, 8).map(r => r[0].slice(0, 30) + ' ' + r[1].toFixed(2)).join('\n  '))
}
