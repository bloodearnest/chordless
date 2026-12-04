import { readFileSync, readdirSync } from 'node:fs'
const R='/home/wavy/chordless/.claude/worktrees/bridge-cse_01QwBWsM2iwhYhMaCh8qsDQm'
const { compareCharts, keyOf } = await import(`${R}/src/js/chart-diff.ts`)
const dir='/home/wavy/chordless/export'
const tally:Record<string,number>={}; let n=0, diffs=0
for (const f of readdirSync(dir).filter(f=>f.endsWith('.cho'))) {
  const id=f.split('-')[0]; let gen; try{gen=readFileSync(`/tmp/jz/gen-all/${id}.cho`,'utf8')}catch{continue}
  const text=readFileSync(`${dir}/${f}`,'utf8'); n++
  const files=readdirSync(dir); const pdf=files.find(x=>x.startsWith(`${id}-lead-`)); const lk=/lead-(.+)\.pdf$/.exec(pdf??'')?.[1]?.replace(/sharp(m?)$/i,'#$1').replace(/flat(m?)$/i,'b$1')??''
const { noteToSemitone } = await import(`${R}/src/js/transpose.ts`)
const t=(k:string)=>{const m=/^([A-G][#b]?)/.exec(k);return m?noteToSemitone(m[1]):-1}
const ck=/\{key:\s*([^}]+)\}/.exec(text)?.[1]??lk
const shift=t(ck)>=0&&t(lk)>=0?t(ck)-t(lk):0
const r=compareCharts(text,gen,{shift})
  for (const s of [...r.chart,...r.sheet]) { for (const d of s.differences){tally[d.kind]=(tally[d.kind]??0)+1;diffs++} for (const v of s.variations) tally[v.kind]=(tally[v.kind]??0)+1 }
}
console.log(n,tally)
