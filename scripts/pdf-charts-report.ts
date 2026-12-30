/**
 * How well the chart in a PDF is read (docs/PDF_CHARTS.md), over real ones, which are not committed. Each PDF that prints a CCLI number is
 * compared with SongSelect's ChordPro of that song, where there is one, in whatever key each is: the words, and every chord by the letter of
 * the words it is on.
 *
 *   node scripts/pdf-charts-report.ts <folder of ChordPro files> <folder of PDFs or .eml files>... [--each]
 */
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import PostalMime from 'postal-mime'
import { parseChord } from '../src/js/chart/transpose.ts'
import { readChartPdf } from '../src/js/import/chart-pdf.ts'

const [charts, ...folders] = process.argv.slice(2).filter(arg => !arg.startsWith('--'))
if (!charts || !folders.length) throw new Error('Give a folder of ChordPro files and one of PDFs')
const each = process.argv.includes('--each')

const NOTES: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }
const pitch = (note: string) =>
  (NOTES[note[0] as string] as number) + (note[1] === '#' ? 1 : note[1] === 'b' ? -1 : 0)

/** A chart as its letters, and its chords from the key with how many letters are before each */
function reduced(chordpro: string) {
  const key = pitch(/\{key:\s*([A-G][#b]?)/.exec(chordpro)?.[1] ?? 'C')
  const sections = [...chordpro.matchAll(/^\{comment: *(.*?)\}/gm)].map(m =>
    (m[1] as string).toLowerCase()
  )
  let words = ''
  const chords: string[] = []
  for (const line of chordpro.split('\n')) {
    // (SongSelect's own file ends with its copyright as lines of words)
    if (/^\s*(?:\{comment: *)?CCLI/i.test(line)) break
    if (/^\s*\{/.test(line)) continue
    const said = line.replace(/\((?:to |repeat|\d)[^)]*\)?/gi, '')
    for (const [, chord, text] of said.matchAll(/\[([^\]]*)\]|([^[]+)/g)) {
      if (text) words += text.toLowerCase().replace(/[^\p{L}]/gu, '')
      else if (chord && parseChord(chord).isValid && /^\(?[A-G]/.test(chord)) {
        const plain = chord.replace(/^\((.*)\)$/, '$1')
        const from = plain.replace(
          /(^|\/)([A-G][#b]?)/g,
          (_, slash: string, note: string) => `${slash}${(pitch(note) - key + 24) % 12}:`
        )
        chords.push(from)
        words += `‹${chords.length - 1}›`
      }
    }
  }
  const at: string[] = []
  const letters = words.replace(/‹(\d+)›/g, (_, n: string, offset: number) => {
    // (the letters round it say where it is, whatever is missed elsewhere)
    const after = words.slice(offset).replace(/‹\d+›/g, '')
    const before = words.slice(0, offset).replace(/‹\d+›/g, '')
    at.push(`${before.slice(-6)}|${after.slice(0, 6)} ${chords[Number(n)]}`)
    return ''
  })
  return { sections, letters, chords, at }
}

/** How many of a list are in the other, each counted once */
function shared(a: string[], b: string[]): number {
  const left = new Map<string, number>()
  for (const one of b) left.set(one, (left.get(one) ?? 0) + 1)
  return a.filter(one => {
    const n = left.get(one) ?? 0
    left.set(one, n - 1)
    return n > 0
  }).length
}

async function* pdfsIn(folder: string): AsyncGenerator<[string, ArrayBuffer]> {
  for (const name of readdirSync(folder).sort()) {
    const file = readFileSync(join(folder, name))
    const bytes = file.buffer.slice(file.byteOffset, file.byteOffset + file.length) as ArrayBuffer
    if (name.endsWith('.pdf')) yield [name, bytes]
    if (!name.endsWith('.eml')) continue
    for (const { filename, content } of (await PostalMime.parse(bytes)).attachments)
      if (/\.pdf$/i.test(filename ?? '')) yield [filename as string, content as ArrayBuffer]
  }
}

const library = new Map<string, string>()
for (const name of readdirSync(charts)) {
  if (!name.endsWith('.cho')) continue
  const text = readFileSync(join(charts, name), 'utf8')
  const ccli = /\{ccli:\s*(\d+)/.exec(text)?.[1]
  if (ccli) library.set(ccli, text)
}

const seen = new Set<string>()
const count = { pdfs: 0, refused: 0, unsure: 0, noTitle: 0, noKey: 0, noSections: 0, compared: 0 }
const total = { sections: [0, 0], sameWords: [0, 0], chords: [0, 0], placed: [0, 0] }
for (const folder of folders) {
  for await (const [name, bytes] of pdfsIn(folder)) {
    const id = Buffer.from(await crypto.subtle.digest('SHA-256', bytes)).toString('hex')
    if (seen.has(id)) continue
    seen.add(id)
    count.pdfs++
    const read = await readChartPdf(bytes)
    if (!read) {
      count.refused++
      console.log(`refused: ${name}`)
      continue
    }
    count.unsure += read.unsure.length
    if (each) for (const line of read.unsure) console.log(`unsure: ${name}: ${line}`)
    if (!read.title) count.noTitle++
    if (!read.key) count.noKey++
    if (!/\{comment: /.test(read.chordpro)) count.noSections++
    const own = read.ccli && library.get(read.ccli)
    // (only SongSelect's own PDFs are of the same chart: a person's of the same song is theirs)
    if (!own || !/^\{(?:tempo|time)/m.test(read.chordpro) || !/-chords-/.test(name)) continue
    count.compared++
    const [a, b] = [reduced(own), reduced(read.chordpro)]
    const add = (sum: number[], found: number, of: number) => {
      sum[0] = (sum[0] as number) + found
      sum[1] = (sum[1] as number) + of
    }
    add(total.sections, shared(a.sections, b.sections), a.sections.length)
    add(total.sameWords, Number(a.letters === b.letters), 1)
    add(total.chords, shared(a.chords, b.chords), a.chords.length)
    add(total.placed, shared(a.at, b.at), a.at.length)
    if (each && a.letters !== b.letters) {
      let i = 0
      while (a.letters[i] === b.letters[i]) i++
      console.log(
        `  first: "${a.letters.slice(i - 15, i + 25)}" read "${b.letters.slice(i - 15, i + 25)}"`
      )
    }
    if (each) {
      const missed = `${shared(a.sections, b.sections)}/${a.sections.length} sections, ${shared(a.at, b.at)}/${a.at.length} chords`
      console.log(`${a.letters === b.letters ? 'same words' : 'OTHER WORDS'}, ${missed}: ${name}`)
    }
  }
}
console.log(count)
for (const [what, [found, of]] of Object.entries(total)) console.log(`${what}: ${found} of ${of}`)
