/** Reading a chart by where its characters are on the page (docs/PDF_CHARTS.md). The pages are made up: real ones are measured by scripts/pdf-charts-report.ts */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { type Glyph, readChartLayout } from '../src/js/import/chart-layout.ts'
import { readChartPdf } from '../src/js/import/chart-pdf.ts'

interface Style {
  size?: number
  font?: string
  /** How wide the font says its letters are, against how wide they are drawn */
  said?: number
}

/** Text drawn from a place on the page, each letter half as wide as its size */
function draw(
  text: string,
  x: number,
  y: number,
  { size = 10, font = 'Sans', said = 1 }: Style = {}
): Glyph[] {
  const wide = size / 2
  return [...text].map((ch, i) => ({
    ch,
    x0: x + i * wide,
    x1: x + i * wide + wide * said,
    y,
    size,
    font,
    space: ch === ' ',
  }))
}
const bold = { font: 'Sans-Bold' }

/** Lines down a page from a place, 14 apart: one that starts with `*` is bold, and an empty one is a gap */
const column = (lines: string[], x = 40, y = 100, style: Style = {}): Glyph[] =>
  lines.flatMap((line, i) =>
    line.startsWith('*')
      ? draw(line.slice(1), x, y + i * 14, { ...style, ...bold })
      : draw(line, x, y + i * 14, style)
  )
const heading = [
  ...draw('A Made Up Song', 40, 40, { size: 20, ...bold }),
  ...draw('Key of G', 500, 36),
]
const read = (...pages: Glyph[][]) => {
  const chart = readChartLayout(pages)
  assert.ok(chart)
  return chart
}
/** The song itself, without what is said about it */
const song = (...pages: Glyph[][]) =>
  read(...pages)
    .chordpro.split('\n')
    .filter(line => !/^\{(?:title|key|artist|ccli|copyright|subtitle|time|tempo):/.test(line))
    .join('\n')
    .trim()

test('a chord is put before the letter it stands over', () => {
  const page = [...heading, ...column(['*Verse 1:', 'G         D', 'The river runs away'])]
  assert.deepEqual(read(page), {
    chordpro:
      '{title: A Made Up Song}\n{key: G}\n\n{comment: Verse 1}\n[G]The river [D]runs away\n',
    title: 'A Made Up Song',
    key: 'G',
    ccli: null,
    unsure: [],
  })
})

test('a chord within a word, before the words and after them', () => {
  assert.equal(song(column(['   G', 'away'])), 'awa[G]y')
  assert.equal(song(column(['G', '     away'])), '[G] away')
  assert.equal(song(column(['G    C  D', 'away'])), '[G]away [C] [D]')
  assert.equal(song(column(['G    C', 'away      we go'])), '[G]away [C] we go')
})

test('chords with no words under them, with their bar lines', () => {
  assert.equal(
    song(column(['*INTRO', '|G|D/F#|', '', '*VERSE 1', 'words here'])),
    '{comment: Intro}\n[|] [G] [|] [D/F#] [|]\n\n{comment: Verse 1}\nwords here'
  )
})

test('short names of sections are read where they are bold, and are chords where not', () => {
  assert.equal(
    song(column(['*V1:', 'one', '*PC:', 'two', '*Ch 2', 'three', '*B:', 'four', 'B', 'five'])),
    '{comment: Verse 1}\none\n\n{comment: Pre-Chorus}\ntwo\n\n{comment: Chorus 2}\nthree\n\n{comment: Bridge}\nfour\n[B]five'
  )
  assert.equal(
    song(column(['(verse 1)', 'G', 'one', '*All together:', 'two'])),
    '{comment: verse 1}\n[G]one\n\n{comment: All together}\ntwo'
  )
})

test('two columns are read one after the other', () => {
  const left = ['*VERSE 1', 'G    D', 'Left one here', 'C', 'Left two here']
  const right = ['*CHORUS', 'C    G', 'Right one here', 'D', 'Right two here']
  assert.equal(
    song([...heading, ...column(left), ...column(right, 300, 101)]),
    '{comment: Verse 1}\n[G]Left [D]one here\n[C]Left two here\n\n{comment: Chorus}\n[C]Right [G] one here\n[D]Right two here'
  )
  // (chords that stand over each other at the ends of the lines are no column)
  const ends = Array.from({ length: 5 }, () => ['G                              D', 'one']).flat()
  assert.equal(song(column(ends)).split('\n')[0], '[G]one [D]')
})

test('a raised part of a chord is in its chord, and touching chords are apart', () => {
  const raised = [
    ...draw('Eb', 40, 100),
    ...draw('2', 50, 96, { size: 8 }),
    ...draw('F', 90, 100),
    ...draw('(4)', 95, 96, { size: 8 }),
    ...draw('words are sung', 40, 114),
  ]
  assert.equal(song(raised), '[Eb2]words are [F(4)]sung')
  assert.equal(song(column(['G EmD/F#G', 'x'])), '[G]x [Em] [D/F#] [G]')
  assert.equal(song(column(['G', 'one', 'DAD', 'two'])), '[G]one\nDAD\ntwo')
})

test('letters that say they are wider than they are drawn', () => {
  const page = column(['G         D', 'The river runs away'], 40, 100, { said: 1.7 })
  assert.equal(song(page), '[G]The river [D]runs away')
})

test('joined letters, and one that is not known', () => {
  const joined = (font: string): Glyph[] => [
    ...draw('G', 40, 100),
    { ch: '\0', x0: 40, x1: 45, y: 114, size: 10, font, space: false, code: 237 },
    ...draw('re', 45, 114),
  ]
  assert.equal(song(joined('Open-Sans-Light')), '[G]fire')
  assert.deepEqual(read(joined('Other')).unsure, ['�re'])
  assert.equal(song([...draw('G', 40, 100), ...draw('ﬁre', 40, 114)]), '[G]fire')
})

test('a row that could be chords or words is kept as it is, and said', () => {
  const chart = read(column(['G', 'one', 'G C hold D', 'two']))
  assert.deepEqual(chart.unsure, ['G C hold D'])
  assert.match(chart.chordpro, /\nG C hold D\ntwo\n/)
})

test('directions beside the chords go after the words', () => {
  assert.equal(song(column(['G      D  (To Chorus)', 'one two'])), '[G]one two [D] (To Chorus)')
})

test('what is said about the song, and the foot of the page', () => {
  const page = [
    ...draw('A Long Title That', 40, 40, { size: 20, ...bold }),
    ...draw('Goes On', 40, 62, { size: 20, ...bold }),
    ...draw('Ann Example | Bo Example', 40, 76, { size: 7 }),
    ...draw('(based on a recording)', 40, 86, { size: 7 }),
    ...draw('Key - Bb | Tempo - 70 | Time - 6/8', 40, 98),
    ...column(['*VERSE', 'Bb', 'one'], 40, 130),
    ...draw('CCLI Song # 1234567', 40, 700),
    ...draw('© 2020 Example Music', 40, 712),
    ...draw('CCLI License # 99', 40, 724),
  ]
  const second = [
    ...draw('A Long Title That Goes On', 40, 40),
    ...draw('Page 2', 40, 700),
    ...column(['F', 'two']),
  ]
  assert.equal(
    read(page, [], second).chordpro,
    `{title: A Long Title That Goes On}
{artist: Ann Example, Bo Example}
{subtitle: (based on a recording)}
{key: Bb}
{time: 6/8}
{tempo: 70}
{ccli: 1234567}
{copyright: 2020 Example Music}

{comment: Verse}
[Bb]one
[F]two
`
  )
})

test('a CCLI number among the writers, a copyright within the song, and a stuck-on note', () => {
  const page = [
    ...heading,
    ...draw('Ann Example, CCLI 7654321', 40, 54),
    ...column(['G', 'one', 'D', 'more', '© 1999 Example', '', 'two']),
    ...draw('mine', 300, 100, { font: 'MarkerFelt-Thin' }),
  ]
  const { chordpro, ccli } = read(page)
  assert.equal(ccli, '7654321')
  assert.match(chordpro, /\{artist: Ann Example\}/)
  assert.match(chordpro, /\{copyright: 1999 Example\}\n\n\[G\]one\n\[D\]more\n\ntwo\n$/)
  const alone = read([...heading, ...draw('CCLI Song # 7654321', 40, 54), ...column(['G', 'one'])])
  assert.equal(alone.ccli, '7654321')
  assert.doesNotMatch(alone.chordpro, /artist/)
})

test('a chord in bold is no name, and a bass note in lower case is put right', () => {
  assert.equal(song(column(['*B', 'one', '*Words', 'D/f#', 'two'])), '[B]one\nWords\n[D/F#]two')
})

test('a long run of figures after a letter is read at once', () => {
  const start = performance.now()
  assert.equal(song(column(['G', 'one', `A${'0'.repeat(60)}!`])), `[G]one\nA${'0'.repeat(60)}!`)
  assert.ok(performance.now() - start < 1000)
})

test('rows of marks alone, and words drawn with no space between them', () => {
  assert.equal(song(column(['G - D', '', '|  |', '- -'])), '[G] - [D]\n[|] [|]\n- -')
  assert.equal(
    song([...draw('G', 40, 100), ...draw('one', 40, 114), ...draw('two', 60, 114)]),
    '[G]one two'
  )
})

test('a line over the title is not in it, and a page of only what is around a song has none of it', () => {
  const page = [
    ...draw('Printed today', 40, 20),
    ...heading,
    ...column(['G', 'one', 'more', 'words']),
  ]
  const chart = read(page, draw('Page 2', 40, 700), [...draw('G', 40, 100)])
  assert.equal(chart.title, 'A Made Up Song')
  assert.match(chart.chordpro, /one\nmore\nwords\n\[G\]\n$/)
})

test('a line of words alone with a letter that is not known is said', () => {
  const page = [...column(['G', 'one']), ...draw('a\0b', 40, 128)]
  assert.deepEqual(read(page).unsure, ['a\uFFFDb'])
})

test('a page with no chords, or no text, has no chart', () => {
  assert.equal(readChartLayout([]), null)
  assert.equal(readChartLayout([[]]), null)
  assert.equal(readChartLayout([column(['only words', 'and more'])]), null)
})

/** A PDF of one page with text at places on it (y is up the page, as a PDF has it) */
function pdfOf(texts: [string, number, number][]): ArrayBuffer {
  const content = texts
    .map(([text, x, y]) => `BT /F1 10 Tf ${x} ${y} Td (${text}) Tj ET`)
    .join('\n')
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 800] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
  ]
  const body = objects.map((object, i) => `${i + 1} 0 obj\n${object}\nendobj\n`).join('')
  const file = `%PDF-1.4\n${body}trailer\n<< /Root 1 0 R /Size 6 >>\n%%EOF`
  return new TextEncoder().encode(file).buffer as ArrayBuffer
}

test('a PDF is read by where its text is', async () => {
  const pdf = pdfOf([
    ['Verse 1', 40, 700],
    ['G', 40, 686],
    ['The river runs', 40, 672],
  ])
  assert.equal((await readChartPdf(pdf))?.chordpro, '{comment: Verse 1}\n[G]The river runs\n')
})

test('a file that is no PDF has no chart', async t => {
  const warn = t.mock.method(console, 'warn', () => {})
  assert.equal(await readChartPdf(new TextEncoder().encode('no').buffer as ArrayBuffer), null)
  assert.ok(warn.mock.callCount() > 0)
})
