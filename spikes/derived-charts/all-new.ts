import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
const R = '/home/wavy/chordless/.claude/worktrees/bridge-cse_01QwBWsM2iwhYhMaCh8qsDQm'
const { readScorePdf } = await import(`${R}/src/js/score-pdfjs.ts`)
const { deriveChordPro } = await import(`${R}/src/js/derive-chordpro.ts`)
const dir = '/home/wavy/chordless/export'
const files = readdirSync(dir)
let n = 0
for (const f of files.filter(f => f.endsWith('.cho'))) {
  const id = f.split('-')[0]!
  const pdf = files.find(x => x.startsWith(`${id}-lead-`))
  if (!pdf) continue
  const buf = readFileSync(`${dir}/${pdf}`)
  const score = await readScorePdf(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength)).catch(() => null)
  if (!score) continue
  writeFileSync(`/tmp/jz/gen-all/${id}.cho`, deriveChordPro(score)); n++
}
console.log('generated', n)
