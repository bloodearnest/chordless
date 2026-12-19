/**
 * The chart read into a typed form (src/js/chart-read.ts, `docs/RECONCILE.md`). Two properties over generated text (see
 * "Property tests" in docs/TESTING.md): any text at all is written back exactly as it was read, and ChordPro (directives, labels
 * with notes, lines of chords and words, blank lines, any line ends and indentation, a CCLI trailer) reads as `ChordProParser`
 * reads it, but for the lines of two directives that it reads as one (and a corner of empty brackets). Then the choices: what a label and a bracket are read as.
 *
 * Seeded, so every run is the same. To look further:
 *   CHORDLESS_FUZZ_RUNS=20000 CHORDLESS_FUZZ_SEED=$RANDOM just test-node tests/chart-read.node.test.ts
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import fc from 'fast-check'
import {
  type LabelPart,
  parseLabel,
  readChart,
  readMark,
  type SectionKind,
  toParsedChart,
  writeChart,
} from '../src/js/chart-read.ts'
import { ChordProParser } from '../src/js/parser.ts'

const params = {
  numRuns: Number(process.env.CHORDLESS_FUZZ_RUNS ?? 500),
  seed: Number(process.env.CHORDLESS_FUZZ_SEED ?? 20261219),
}

/** Text made mostly of what ChordPro gives meaning to */
const chordproish = fc.string({
  unit: fc.oneof(
    { weight: 6, arbitrary: fc.constantFrom(...'abcGDE7m#/'.split('')) },
    {
      weight: 3,
      arbitrary: fc.constantFrom('[', ']', '{', '}', ':', '(', ')', '|', '.', '*', '~', ' ', '\t'),
    },
    { weight: 2, arbitrary: fc.constantFrom('\n', '\r\n', '\r', ' ', '﻿', 'é', '😀') },
    {
      weight: 1,
      arbitrary: fc.constantFrom(
        '{comment:',
        '{keychange:',
        '{key: G}',
        'CCLI Song # 123',
        'N.C.',
        '[||:]'
      ),
    }
  ),
  maxLength: 200,
})

test('any text is written back exactly as it was read', () => {
  fc.assert(
    fc.property(chordproish, text => writeChart(readChart(text)) === text),
    params
  )
  fc.assert(
    fc.property(
      fc.string({ unit: 'grapheme', maxLength: 100 }),
      text => writeChart(readChart(text)) === text
    ),
    params
  )
})

const space = fc.constantFrom('', ' ', '  ', '\t')
const directiveLine = fc
  .tuple(
    space,
    fc.constantFrom('title', 'key', 'artist', 'tempo', 'keychange', 'x_chordless_range', 'soc'),
    space,
    chordproish
  )
  .map(([gap, name, more, value]) => `{${name}${gap}:${more}${value.replace(/[{}\r\n]/g, '')}}`)
const labelLine = fc
  .tuple(
    fc.constantFrom(
      'Verse 1',
      'Chorus 1a',
      'Bridge',
      'Pre-Chorus 2',
      '~~',
      'Intro / Turnaround',
      ''
    ),
    fc.option(fc.constantFrom('(a cappella)', 'x2', '{note}', 'a}b'))
  )
  .map(([label, note]) => `{comment: ${label}}${note ? ` ${note}` : ''}`)
const contentLine = chordproish.map(text => text.replace(/[\r\n]/g, ''))
const chartText = fc
  .tuple(
    fc.array(
      fc.tuple(
        space,
        fc.oneof(
          directiveLine,
          labelLine,
          contentLine,
          fc.constant(''),
          fc.constant('CCLI Song # 7')
        ),
        space,
        fc.constantFrom('\n', '\r\n', '\r')
      ),
      { maxLength: 25 }
    )
  )
  .map(([lines]) => lines.map(([before, line, after, eol]) => before + line + after + eol).join(''))

/**
 * Where this reads a line otherwise than `ChordProParser`, on purpose: a line of two directives, which it reads as one (and
 * lost a label to); and an empty `[]` right before a `[` that is not closed, where it joins the words on both sides of the
 * `[]` into one segment, and this keeps them two (shown the same)
 */
const readOtherwise = (text: string) =>
  text
    .split(/\r\n?|\n/)
    .some(
      line =>
        /^(?:\{[^{}]*\}\s*){2,}$/.test(line.trim()) ||
        /^\{comment:[^}]*\}\s*(?:\{[^{}]*\}\s*)+$/.test(line.trim()) ||
        /\[\]\[[^\]]*(?:\[|$)/.test(line)
    )

test('ChordPro is read as ChordProParser reads it, but for a line of two directives', () => {
  fc.assert(
    fc.property(chartText, text => {
      fc.pre(!readOtherwise(text))
      assert.deepStrictEqual(toParsedChart(readChart(text)), new ChordProParser().parse(text))
    }),
    params
  )
})

test('a line of two directives is read as two, and a key change is the key of the sections after it', () => {
  const chart = readChart(
    [
      '{title: Song}',
      '{key: C}',
      '{comment: Verse 1}',
      '[C]Words',
      '{keychange: D}{comment: Verse 2}',
      '[D]Words',
      '{comment: Chorus} {keychange: E}',
      '[E]Words',
    ].join('\n')
  )
  assert.deepStrictEqual(
    chart.sections.map(section => [section.label?.text, section.key, section.after]),
    [
      ['Verse 1', 'C', null],
      ['Verse 2', 'D', null],
      ['Chorus', 'E', null],
    ]
  )
  // (and so in the shape the app reads: ChordProParser lost "Verse 2", and showed "{keychange: E}" as a note)
  const parsed = toParsedChart(chart)
  assert.deepStrictEqual(
    parsed.sections.map(section => [section.label, section.note]),
    [
      ['Verse 1', undefined],
      ['Verse 2', undefined],
      ['Chorus', undefined],
    ]
  )
  assert.equal(parsed.metadata.keychange, 'E')
})

test('a label is read as a kind, a number, a variant and a note', () => {
  const part = (
    kind: SectionKind,
    name: string,
    number: number | null = null,
    variant: string | null = null
  ): LabelPart => ({
    kind,
    name,
    number,
    variant,
  })
  const cases: [
    string,
    ReturnType<typeof parseLabel>['parts'],
    Partial<ReturnType<typeof parseLabel>>,
  ][] = [
    ['Verse 1', [part('verse', 'Verse', 1)], {}],
    ['Chorus 1a', [part('chorus', 'Chorus', 1, 'a')], {}],
    ['Chorus 1B', [part('chorus', 'Chorus', 1, 'b')], {}],
    ['VERSE 2', [part('verse', 'VERSE', 2)], {}],
    ['PRE CHORUS', [part('pre-chorus', 'PRE CHORUS')], {}],
    ['Pre-Chorus 1a', [part('pre-chorus', 'Pre-Chorus', 1, 'a')], {}],
    ['Bridge A - twice', [part('bridge', 'Bridge', null, 'a')], { note: 'twice' }],
    ['Bridge 2   (a cappella)', [part('bridge', 'Bridge', 2)], { note: 'a cappella' }],
    ['Outro  -  5/4', [part('outro', 'Outro')], { time: '5/4', note: null }],
    ['Intro / Turnaround', [part('intro', 'Intro'), part('turnaround', 'Turnaround')], {}],
    ['Bridge 1a / 1b', [part('bridge', 'Bridge', 1, 'a'), part('bridge', 'Bridge', 1, 'b')], {}],
    [
      'Chorus 1 and 2 (sung together)',
      [part('chorus', 'Chorus', 1), part('chorus', 'Chorus', 2)],
      { note: 'sung together', together: true },
    ],
    ['Yoruba', [part('other', 'Yoruba')], {}],
    ['~~', [], { continues: true }],
  ]
  for (const [text, parts, more] of cases) {
    const label = parseLabel(text)
    assert.deepStrictEqual(label.parts, parts, text)
    for (const [key, value] of Object.entries(more))
      assert.deepStrictEqual(label[key as keyof typeof label], value, text)
  }
  assert.equal(parseLabel('Chorus', '(first time a cappella)').note, 'first time a cappella')
})

test('a bracket is read as what it holds', () => {
  const cases: [string, ReturnType<typeof readMark>][] = [
    ['G', { type: 'chord', chord: 'G', optional: false }],
    ['F2(no3)', { type: 'chord', chord: 'F2(no3)', optional: false }],
    ['(E/G#)', { type: 'chord', chord: 'E/G#', optional: true }],
    ['(E2(no3))', { type: 'chord', chord: 'E2(no3)', optional: true }],
    ['Ab/C**', { type: 'chord', chord: 'Ab/C', optional: false, footnote: 2 }],
    ['N.C.', { type: 'no-chord', optional: false }],
    ['(N.C.)', { type: 'no-chord', optional: true }],
    ['|', { type: 'bar' }],
    ['||', { type: 'double-bar' }],
    ['||:', { type: 'repeat-start' }],
    [':||', { type: 'repeat-end' }],
    ['.', { type: 'beat' }],
    ['*', { type: 'footnote', footnote: 1 }],
    ['', { type: 'empty' }],
    ['(', { type: 'unknown' }],
    ['Ancient of', { type: 'unknown' }],
  ]
  for (const [raw, mark] of cases) assert.deepStrictEqual(readMark(raw), mark, raw)
})

test('a line is sung, or a line of bars', () => {
  const chart = readChart('{comment: Intro}\n[||:] [Eb] [|] [Gm] [.] [:||]\n[C]Words [G]here\n')
  assert.deepStrictEqual(
    chart.sections[0]?.lines.map(line => line.kind),
    ['bars', 'sung']
  )
})

test('every kind of line is written back as it was', () => {
  const text = [
    '\ufeff{title: Song}  ',
    '{soc}',
    '  {comment: Chorus}   (first time a cappella)',
    '\t[G]Words [|] [C',
    '   ',
    '{comment: ~~}{keychange: A}',
    'CCLI Song # 123',
    '',
    'CCLI License # 456\r\n',
  ].join('\r\n')
  const chart = readChart(text)
  assert.equal(writeChart(chart), text)
  assert.deepStrictEqual(chart.source[1], {
    indent: '',
    trail: '',
    eol: '\r\n',
    type: 'directives',
    parts: [{ type: 'directive', raw: 'soc', name: 'soc', value: null }],
  })
  assert.deepStrictEqual(chart.trailer, ['CCLI Song # 123', 'CCLI License # 456'])
  assert.equal(chart.ccliSongNumber, '123')
  assert.equal(chart.sections[0]?.after, '(first time a cappella)')
  assert.equal(chart.sections[1]?.label?.continues, true)
})
