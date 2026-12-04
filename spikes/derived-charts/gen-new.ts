import { readdirSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs'
const R = '/home/wavy/chordless/.claude/worktrees/bridge-cse_01QwBWsM2iwhYhMaCh8qsDQm'
const { readScorePdf } = await import(`${R}/src/js/score-pdfjs.ts`)
const { deriveChordPro } = await import(`${R}/src/js/derive-chordpro.ts`)
const dir = '/home/wavy/chordless/export'
const out = '/tmp/jz/gen'
mkdirSync(out, { recursive: true })
const files = readdirSync(dir)
const want = /great-is|love-came|still-in|lion-and|blood-of|alone-can|same-god|ancient|our-god|you-are-good/i
for (const f of files.filter(f => f.endsWith('.cho') && want.test(f))) {
  const id = f.split('-')[0]!
  const pdf = files.find(x => x.startsWith(`${id}-lead-`))
  if (!pdf) continue
  const buf = readFileSync(`${dir}/${pdf}`)
  const score = await readScorePdf(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength)).catch(() => null)
  if (!score) { console.log('no score', f); continue }
  const orig = readFileSync(`${dir}/${f}`, 'utf8')
  const key = /lead-(.+)\.pdf$/.exec(pdf)![1]!.replace(/sharp(m?)$/i, '#$1').replace(/flat(m?)$/i, 'b$1')
  const meta = orig.split('\n').filter(l => /^\{(title|subtitle|artist|ccli|copyright|tempo|time)/i.test(l)).map(l => l.replace(/^\{title:\s*(.*)\}$/i, '{title: $1 (generated)}'))
  writeFileSync(`${out}/${f.replace(/\.cho$/, '')}-generated.cho`, `${meta.join('\n')}\n{key: ${key}}\n\n${deriveChordPro(score)}`)
  console.log('ok', f)
}
