import { readFileSync, readdirSync } from 'node:fs'
const R='/home/wavy/chordless/.claude/worktrees/bridge-cse_01QwBWsM2iwhYhMaCh8qsDQm'
const { readScorePdf } = await import(`${R}/src/js/score-pdfjs.ts`)
const dir='/home/wavy/chordless/export'
const pdf=readdirSync(dir).find(f=>f.startsWith(process.argv[2]+'-lead-'))!
const b=readFileSync(`${dir}/${pdf}`)
const s=await readScorePdf(b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength))
s.measures.forEach((m:any,i:number)=>{ if(i>=Number(process.argv[3])&&i<=Number(process.argv[4])) console.log(i,m.number,m.section??'-','end',m.ending?.label??'-',m.barline,m.repeatStart?'R:':'', m.chords.map((c:any)=>c.start+c.text).join(','),'|',m.voices.flat().filter((e:any)=>!e.cue).map((e:any)=>e.kind==='rest'?`r${e.start}/${e.duration}`:`${e.start}/${e.duration}:${e.syllables.join('~')}`).join(' ')) })
