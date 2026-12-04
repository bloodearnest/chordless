import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
const R = '/home/wavy/chordless/.claude/worktrees/bridge-cse_01QwBWsM2iwhYhMaCh8qsDQm'
const { readScorePdf } = await import(`${R}/src/js/score-pdfjs.ts`)
const { deriveSections, toChordPro } = await import(`${R}/src/js/derive-chordpro.ts`)
const { ChordProParser } = await import(`${R}/src/js/parser.ts`)
const dir = '/home/wavy/chordless/export'
const files = readdirSync(dir)
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '')
const fix = (w: string) => w.replace(/^evr/, 'ever').replace(/^heavn/, 'heaven').replace(/^nevr/, 'never').replace(/^ovr/, 'over')

interface AuthLine { sec: string; ws: string[]; surf: string[] }
function authored(text: string) {
  const out: { label: string; lines: AuthLine[] }[] = []
  for (const sec of new ChordProParser().parse(text).sections as any[]) {
    const lines: AuthLine[] = []
    for (const l of sec.lines) {
      const tx = l.segments.map((g: any) => g.lyrics).join('')
      if (/alt(ernate|\.)?\s*lyrics/i.test(tx)) continue
      const raw = tx.replace(/\s-\s/g, '').split(/\s+/).filter(Boolean)
      const surf = raw.filter(r => norm(r)), ws = surf.map(norm)
      if (ws.length) lines.push({ sec: sec.label ?? '', ws, surf })
    }
    out.push({ label: sec.label ?? '', lines })
  }
  return out
}
type W = { toks: { chord: string; text: string }[]; n: string }
function reconcile(secs: any[], A: ReturnType<typeof authored>, opts: { join: boolean; spell: boolean; breaks: boolean; labels: boolean }) {
  const vocab = new Map<string, string>() // normalised -> authored surface
  const endPairs = new Set<string>(), innerPairs = new Set<string>()
  for (const s of A) for (const l of s.lines) {
    l.ws.forEach((w, i) => { const k = fix(w); if (!vocab.has(k)) vocab.set(k, l.surf[i]!) })
  }
  for (const s of A) s.lines.forEach((l, li) => {
    for (let i = 0; i + 1 < l.ws.length; i++) innerPairs.add(fix(l.ws[i]!) + ' ' + fix(l.ws[i + 1]!))
    const nx = s.lines[li + 1]; if (nx) endPairs.add(fix(l.ws[l.ws.length - 1]!) + ' ' + fix(nx.ws[0]!))
  })
  return secs.map(sec => {
    // words of the section, with where the generator broke the lines
    const words: W[] = []; const brk: boolean[] = []
    for (const line of sec.lines) {
      let cur: W = { toks: [], n: '' }
      for (const t of line) { cur.toks.push(t); cur.n += norm(t.text); if (/\s$/.test(t.text)) { words.push(cur); brk.push(false); cur = { toks: [], n: '' } } }
      if (cur.toks.length) { words.push(cur); brk.push(false) }
      if (brk.length) brk[brk.length - 1] = true
    }
    let ws = words
    if (opts.join) {
      const out: W[] = [], ob: boolean[] = []
      for (let i = 0; i < ws.length; i++) {
        const a = ws[i]!, b = ws[i + 1]
        if (b && !brk[i] && !vocab.has(fix(a.n)) && !vocab.has(fix(b.n)) && vocab.has(fix(a.n + b.n))) {
          const last = a.toks[a.toks.length - 1]!; last.text = last.text.trim()
          out.push({ toks: [...a.toks, ...b.toks], n: a.n + b.n }); ob.push(brk[i + 1]!); i++
        } else { out.push(a); ob.push(brk[i]!) }
      }
      ws = out; brk.length = 0; brk.push(...ob)
    }
    if (opts.spell) for (const w of ws) {
      const surf = vocab.get(fix(w.n))
      if (w.toks.length === 1 && surf && norm(surf) !== w.n && fix(w.n) === fix(norm(surf))) {
        const t = w.toks[0]!; const punct = /[^\w\s']+$/.exec(t.text.trim())?.[0] ?? ''
        t.text = surf.replace(/[^\w']+$/, '') + punct + ' '
      }
    }
    // the authored section these words are of (most word pairs in common)
    const mine = new Set<string>(); ws.slice(1).forEach((w, i) => mine.add(fix(ws[i]!.n) + ' ' + fix(w.n)))
    let bestSec: (typeof A)[number] | null = null, bs = 0
    for (const s of A) { const theirs = new Set<string>(); for (const l of s.lines) l.ws.slice(1).forEach((w, i) => theirs.add(fix(l.ws[i]!) + ' ' + fix(w)))
      let h = 0; for (const p of mine) if (theirs.has(p)) h++
      const sc = h / Math.max(1, mine.size); if (sc > bs) { bs = sc; bestSec = s } }
    // line ends carried over by aligning the words with that section's (longest common subsequence)
    const carried = new Map<number, boolean>()
    if (opts.align && bestSec && bs >= 0.5) {
      const bw: string[] = [], bEnd: boolean[] = []
      for (const l of bestSec.lines) l.ws.forEach((w, k) => { bw.push(fix(w)); bEnd.push(k === l.ws.length - 1) })
      const gw = ws.map(w => fix(w.n))
      const d = Array.from({ length: gw.length + 1 }, () => new Uint16Array(bw.length + 1))
      for (let i = gw.length - 1; i >= 0; i--) for (let j = bw.length - 1; j >= 0; j--) d[i]![j] = gw[i] === bw[j] ? d[i + 1]![j + 1]! + 1 : Math.max(d[i + 1]![j]!, d[i]![j + 1]!)
      let i = 0, j = 0
      const anchors: [number, number][] = []
      while (i < gw.length && j < bw.length) { if (gw[i] === bw[j]) { carried.set(i, bEnd[j]!); anchors.push([i, j]); i++; j++ } else if (d[i + 1]![j]! >= d[i]![j + 1]!) i++; else j++ }
      if (opts.subst) {
        const lev = (a: string, b: string) => { const m = Array.from({ length: a.length + 1 }, (_, x) => [x, ...new Array(b.length).fill(0)]); for (let y = 1; y <= b.length; y++) m[0]![y] = y; for (let x = 1; x <= a.length; x++) for (let y = 1; y <= b.length; y++) m[x]![y] = Math.min(m[x - 1]![y]! + 1, m[x]![y - 1]! + 1, m[x - 1]![y - 1]! + (a[x - 1] === b[y - 1] ? 0 : 1)); return m[a.length]![b.length]! }
        const surfs: string[] = []; for (const l of bestSec.lines) l.surf.forEach(sf => surfs.push(sf))
        const ends: [number, number][] = [[-1, -1], ...anchors, [gw.length, bw.length]]
        for (let k = 0; k + 1 < ends.length; k++) {
          const [i0, j0] = ends[k]!, [i1, j1] = ends[k + 1]!
          const gi = i1 - i0 - 1, bj = j1 - j0 - 1
          if (gi > 0 && gi === bj) for (let q = 0; q < gi; q++) {
            const g = ws[i0 + 1 + q]!, bwd = bw[j0 + 1 + q]!
            if (lev(fix(g.n), bwd) <= 2 && Math.abs(g.n.length - bwd.length) <= 2 && g.n.length >= 3) {
              const surf = surfs[j0 + 1 + q]!.replace(/[^\w']+$/, '')
              const punct = /[^\w\s']+$/.exec(g.toks.map(x => x.text).join('').trim())?.[0] ?? ''
              g.toks[0]!.text = surf + punct + ' '; for (let z = 1; z < g.toks.length; z++) g.toks[z]!.text = ''
              g.n = norm(surf)
            }
          }
        }
      }
    }
    let lines: { chord: string; text: string }[][] = []
    let line: { chord: string; text: string }[] = []
    ws.forEach((w, i) => {
      line.push(...w.toks)
      let cut = brk[i]!
      const nx = ws[i + 1]
      if (opts.breaks && nx) {
        const pr = fix(w.n) + ' ' + fix(nx.n)
        const e = endPairs.has(pr), inn = innerPairs.has(pr)
        if (e && !inn) cut = true; else if (inn && !e) cut = false
      }
      if (opts.align && carried.has(i)) cut = carried.get(i)!
      if (cut || !nx) { lines.push(line); line = [] }
    })
    let name = sec.name, verse = sec.verse
    if (opts.labels && ws.length >= 3 && bestSec && bs >= 0.5 && bestSec.label) { name = bestSec.label; verse = 0 }
    return { ...sec, name, verse, lines }
  })
}
// -------- evaluation
const songs: { id: string; auth: ReturnType<typeof authored>; score: any; text: string }[] = []
for (const f of files.filter(f => f.endsWith('.cho'))) {
  const id = f.split('-')[0]!
  const pdf = files.find(x => x.startsWith(`${id}-lead-`)); if (!pdf) continue
  const b = readFileSync(`${dir}/${pdf}`)
  const score = await readScorePdf(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)).catch(() => null)
  if (!score) continue
  const text = readFileSync(`${dir}/${f}`, 'utf8')
  songs.push({ id, auth: authored(text), score, text })
}
const breaksOf = (A: ReturnType<typeof authored>) => { const s = new Set<string>(); for (const sec of A) sec.lines.forEach((l, i) => { const n = sec.lines[i + 1]; if (n) s.add(fix(l.ws[l.ws.length - 1]!) + ' ' + fix(n.ws[0]!)) }); return s }
const lineKey = (l: string[]) => l.map(fix).join(' ')
function score(opts: any) {
  let tp = 0, gen = 0, ref = 0, exact = 0, lines = 0, labelOk = 0, labels = 0, pairHit = 0, pairs = 0
  for (const s of songs) {
    const G = reconcile(deriveSections(s.score), s.auth, opts)
    const text = toChordPro(G)
    const GA = authored(text)
    const gb = breaksOf(GA), ab = breaksOf(s.auth)
    for (const x of gb) if (ab.has(x)) tp++
    gen += gb.size; ref += ab.size
    const gl = new Set(GA.flatMap(x => x.lines.map(l => lineKey(l.ws))))
    for (const sec of s.auth) for (const l of sec.lines) { lines++; if (gl.has(lineKey(l.ws))) exact++ }
    const names = new Set(G.map((x: any) => x.name))
    for (const sec of s.auth) if (sec.lines.length) { labels++; if (names.has(sec.label)) labelOk++ }
    const ap = new Set<string>(); for (const sec of s.auth) for (const l of sec.lines) l.ws.slice(1).forEach((w, i) => ap.add(fix(l.ws[i]!) + ' ' + fix(w)))
    const gp = new Set<string>(); for (const sec of GA) for (const l of sec.lines) l.ws.slice(1).forEach((w, i) => gp.add(fix(l.ws[i]!) + ' ' + fix(w)))
    for (const p of ap) { pairs++; if (gp.has(p)) pairHit++ }
  }
  const p = tp / gen, r = tp / ref
  return `breaks F1 ${(2 * p * r / (p + r)).toFixed(3)} (P ${p.toFixed(2)} R ${r.toFixed(2)}) | authored lines reproduced exactly ${(exact / lines * 100).toFixed(1)}% | section labels found ${(labelOk / labels * 100).toFixed(1)}% | word pairs ${(pairHit / pairs * 100).toFixed(1)}%`
}

const FULL = { join: true, spell: true, breaks: true, labels: true, align: true, subst: true }
const perSong: { id: string; exact: number; lines: number; causes: Record<string, number>; samples: string[] }[] = []
for (const s of songs) {
  const G = reconcile(deriveSections(s.score), s.auth, FULL)
  const GA = authored(toChordPro(G))
  const gl = new Set(GA.flatMap(x => x.lines.map(l => lineKey(l.ws))))
  const gp = new Set<string>(); for (const sec of GA) for (const l of sec.lines) l.ws.slice(1).forEach((w, i) => gp.add(fix(l.ws[i]!) + ' ' + fix(w)))
  const gw = new Set<string>(); for (const sec of GA) for (const l of sec.lines) for (const w of l.ws) gw.add(fix(w))
  const causes: Record<string, number> = {}; const samples: string[] = []; let exact = 0, lines = 0
  for (const sec of s.auth) for (const l of sec.lines) {
    lines++
    if (gl.has(lineKey(l.ws))) { exact++; continue }
    const surf = l.surf.join(' ')
    let cause: string
    if (/\(|\bto\b.*\b(chorus|verse|bridge|ending|coda|tag)\b|repeat|\bx\b/i.test(surf) && /[()]/.test(surf)) cause = 'a cue or direction in the chart ("(To Chorus)", "(Repeat)")'
    else if (l.ws.every(w => gw.has(fix(w)))) {
      const ps = l.ws.slice(1).map((w, i) => fix(l.ws[i]!) + ' ' + fix(w))
      cause = ps.every(p => gp.has(p)) ? 'same words, the lines are cut differently' : 'same words, in another order or grouping'
    } else if (l.ws.some(w => !gw.has(fix(w))) && l.ws.filter(w => !gw.has(fix(w))).length <= 2) cause = 'one or two words differ (spelling, a split word, a word the sheet lacks)'
    else cause = 'many words absent from the sheet (another language, a section only the chart has)'
    causes[cause] = (causes[cause] ?? 0) + 1
    if (samples.length < 3) samples.push(`[${cause.slice(0, 22)}] ${surf}`)
  }
  perSong.push({ id: s.id, exact, lines, causes, samples })
}
const tot: Record<string, number> = {}
for (const p of perSong) for (const [k, v] of Object.entries(p.causes)) tot[k] = (tot[k] ?? 0) + v
console.log('residual authored lines by cause:'); for (const [k, v] of Object.entries(tot).sort((a, b) => b[1] - a[1])) console.log(' ', v, k)
const rate = perSong.map(p => p.exact / Math.max(1, p.lines - (p.causes['a cue or direction in the chart ("(To Chorus)", "(Repeat)")'] ?? 0)))
const c = (lo: number, hi: number) => rate.filter(r => r >= lo && r < hi).length
console.log('songs by share of authored lines reproduced exactly: >=98%', c(0.98, 2), '| 95-98%', c(0.95, 0.98), '| 90-95%', c(0.9, 0.95), '| 80-90%', c(0.8, 0.9), '| <80%', c(0, 0.8))
console.log('worst:', perSong.sort((a, b) => a.exact / a.lines - b.exact / b.lines).slice(0, 6).map(p => `${p.id} ${(p.exact / p.lines * 100) | 0}%`).join(', '))
