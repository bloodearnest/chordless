import { readFileSync, readdirSync } from 'node:fs'
const R='/home/wavy/chordless/.claude/worktrees/bridge-cse_01QwBWsM2iwhYhMaCh8qsDQm'
const { readScorePdf } = await import(`${R}/src/js/score-pdfjs.ts`)
const dir='/home/wavy/chordless/export'
const [id, pat] = [process.argv[2]!, new RegExp(process.argv[3]!, 'i')]
const pdf=readdirSync(dir).find(f=>f.startsWith(id+'-lead-'))!
const b=readFileSync(`${dir}/${pdf}`)
const s=await readScorePdf(b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength))
s.measures.forEach((m:any,i:number)=>{ const notes=m.voices.flat().filter((e:any)=>e.kind==='note'&&!e.cue); if (notes.some((e:any)=>e.syllables.some((x:string)=>pat.test(x)))) console.log(i,m.number,m.section??'-', notes.map((e:any)=>e.start+':'+JSON.stringify(e.syllables)).join(' ')) })
