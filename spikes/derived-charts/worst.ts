import { readdirSync, readFileSync } from 'node:fs'
const R = '/home/wavy/chordless/.claude/worktrees/bridge-cse_01QwBWsM2iwhYhMaCh8qsDQm'
const { ChordProParser } = await import(`${R}/src/js/parser.ts`)
const dir = '/home/wavy/chordless/export'
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '')
const linesOf = (t: string) => { const out: { sec: string; text: string; ws: string[] }[] = []; for (const sec of new ChordProParser().parse(t).sections as any[]) for (const l of sec.lines) { const tx = l.segments.map((g: any) => g.lyrics).join(''); if (/alt(ernate|\.)?\s*lyrics/i.test(tx)) continue; const ws = tx.replace(/\s-\s/g, '').split(/\s+/).map(norm).filter(Boolean); if (ws.length) out.push({ sec: sec.label ?? '', text: tx.replace(/\s+/g, ' ').trim(), ws }) } return out }
const pairs = (ls: { ws: string[] }[]) => { const s = new Set<string>(); for (const l of ls) l.ws.slice(1).forEach((w, i) => s.add(l.ws[i] + ' ' + w)); return s }
for (const name of process.argv.slice(2)) {
  const f = readdirSync(dir).find(x => x.endsWith('.cho') && x.includes(name))!
  const id = f.split('-')[0]!
  const A = linesOf(readFileSync(`${dir}/${f}`, 'utf8')), G = linesOf(readFileSync(`/tmp/jz/gen-all/${id}.cho`, 'utf8'))
  const gp = pairs(G)
  console.log(`\n=== ${f}  (${A.length} authored lines, ${G.length} generated)`)
  for (const l of A) {
    const ps = l.ws.slice(1).map((w, i) => l.ws[i] + ' ' + w); if (ps.length < 2) continue
    const miss = ps.filter(p => !gp.has(p)).length
    if (miss / ps.length >= 0.4) console.log(`  [${l.sec}] ${(miss / ps.length * 100) | 0}% missing: ${l.text}`)
  }
  console.log('  generated sections:', [...new Set(G.map(g => g.sec))].join(' | '))
}
