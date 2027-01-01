/**
 * The chart read into a typed form (src/js/chart/chart-read.ts, `docs/RECONCILE.md`). Two properties over generated text (see
 * "Property tests" in docs/TESTING.md): any text at all is written back exactly as it was read, and ChordPro (directives, labels
 * with notes, lines of chords and words, blank lines, any line ends and indentation, a CCLI trailer) reads as `ChordProParser`
 * reads it (but for a corner of empty brackets). Then the choices: what a label and a bracket are read as.
 *
 * Seeded, so every run is the same. To look further:
 *   CHORDLESS_FUZZ_RUNS=20000 CHORDLESS_FUZZ_SEED=$RANDOM just test-node tests/chart-read.node.test.ts
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as fc from 'fast-check'
import {
  type Mark,
  readChart,
  readMark,
  toParsedChart,
  writeChart,
} from '../src/js/chart/chart-read.ts'
import { ChordProParser } from '../src/js/chart/parser.ts'
import { type LabelPart, parseLabel, type SectionKind } from '../src/js/chart/section-label.ts'
import { noteToSemitone, parseChord, transposeChordBySemitones } from '../src/js/chart/transpose.ts'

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
    { weight: 2, arbitrary: fc.constantFrom('\n', '\r\n', '\r', '\u00a0', '\ufeff', 'é', '😀') },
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

test('any text is written back exactly as it was read', async () => {
  await fc.assert(
    fc.property(chordproish, text => writeChart(readChart(text)) === text),
    params
  )
  await fc.assert(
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
    fc.constantFrom(
      'title',
      'key',
      'artist',
      'tempo',
      'keychange',
      'x_chordless_range',
      'x_chordless_part',
      'soc'
    ),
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
 * Where this reads a line otherwise than `ChordProParser`, on purpose: an empty `[]` right before a `[` that is not closed, where
 * it joins the words on both sides of the `[]` into one segment, and this keeps them two (shown the same)
 */
const readOtherwise = (text: string) =>
  text.split(/\r\n?|\n/).some(line => /\[\]\[[^\]]*(?:\[|$)/.test(line))

test('ChordPro is read as ChordProParser reads it', async () => {
  await fc.assert(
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
  // (and so in the shape the app reads, which gives a section a key only where a `{keychange}` has moved it)
  const parsed = toParsedChart(chart)
  assert.deepStrictEqual(
    parsed.sections.map(section => [section.label, section.note, section.key]),
    [
      ['Verse 1', undefined, undefined],
      ['Verse 2', undefined, 'D'],
      ['Chorus', undefined, 'E'],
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
    // (a name cut short, as the sheets box some: four letters or more that begin one kind's name only)
    ['INSTR', [part('instrumental', 'INSTR')], {}],
    ['Instr. 2', [part('instrumental', 'Instr.', 2)], {}],
    ['TURNAROUN', [part('turnaround', 'TURNAROUN')], {}],
    ['INTER', [part('interlude', 'INTER')], {}],
    ['PRE', [part('other', 'PRE')], {}],
    ['Coda', [part('coda', 'Coda')], {}],
    ['~~', [], { continues: true }],
  ]
  for (const [text, parts, more] of cases) {
    const label = parseLabel(text)
    assert.deepStrictEqual(label.parts, parts, text)
    for (const [key, value] of Object.entries(more))
      assert.deepStrictEqual(label[key as keyof typeof label], value, text)
  }
  assert.equal(parseLabel('Chorus', '(first time a cappella)').note, 'first time a cappella')
  // (found by the model: a note after `~~` kept its brackets)
  assert.equal(parseLabel('~~', '(x2)').note, 'x2')
})

test('a bracket is read as what it holds', () => {
  const cases: [string, Mark][] = [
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

// The model: a chart as what it means (labels, key changes, lines of words and brackets, a trailer), written as ChordPro in any
// layout, must be read back as that model.

const KIND_NAMES: [SectionKind, string[]][] = [
  ['verse', ['Verse', 'VERSE', 'verse']],
  ['pre-chorus', ['Pre-Chorus', 'Pre Chorus', 'PRE CHORUS', 'PreChorus']],
  ['chorus', ['Chorus', 'CHORUS', 'Refrain']],
  ['post-chorus', ['Post-Chorus']],
  ['bridge', ['Bridge', 'BRIDGE']],
  ['intro', ['Intro', 'INTRO']],
  ['instrumental', ['Instrumental', 'Solo']],
  ['interlude', ['Interlude']],
  ['turnaround', ['Turnaround', 'Turn Around']],
  ['ending', ['Ending']],
  ['outro', ['Outro']],
  ['tag', ['Tag', 'TAG']],
  ['vamp', ['Vamp']],
  ['riff', ['Riff']],
  ['coda', ['Coda']],
  ['other', ['Yoruba', 'Spoken Word', 'Choir']],
]
const nameArb = fc
  .constantFrom(...KIND_NAMES)
  .chain(([kind, names]) => fc.constantFrom(...names).map(name => ({ kind, name })))

/** A part of a label, as written and as it should be read */
const partArb = fc
  .tuple(
    nameArb,
    fc.option(fc.integer({ min: 1, max: 12 }), { nil: null }),
    fc.option(fc.constantFrom('a', 'b', 'c', 'A', 'B'), { nil: null })
  )
  .map(([{ kind, name }, number, letter]) => {
    // (a letter alone is a capital: `Bridge A`; after a number it is either: `Chorus 1b`, `Chorus 1B`)
    const variant = number === null && letter !== null ? letter.toUpperCase() : letter
    const written =
      number !== null ? `${name} ${number}${variant ?? ''}` : variant ? `${name} ${variant}` : name
    return {
      written,
      part: { kind, name, number, variant: variant?.toLowerCase() ?? null } as LabelPart,
    }
  })

const NOTE_WORDS = [
  'twice',
  'a cappella',
  'sung together',
  'softly',
  'x2',
  'build',
  'first time only',
]
const labelArb = fc.oneof(
  {
    weight: 1,
    arbitrary: fc.constant({
      text: '~~',
      parts: [] as LabelPart[],
      continues: true,
      dash: null,
      bracket: null,
      time: null,
    }),
  },
  {
    weight: 9,
    arbitrary: fc
      .tuple(
        partArb,
        fc.option(
          fc.tuple(
            fc.constantFrom(' / ', ' and ', ' & '),
            fc.oneof(
              partArb,
              fc.tuple(
                fc.integer({ min: 1, max: 9 }),
                fc.option(fc.constantFrom('a', 'b'), { nil: null })
              )
            )
          ),
          { nil: null }
        ),
        fc.option(
          fc.oneof(
            fc.constantFrom(...NOTE_WORDS),
            fc.constantFrom('3/4', '4/4', '6/8').map(time => ({ time }))
          ),
          {
            nil: null,
          }
        ),
        fc.option(fc.constantFrom(...NOTE_WORDS), { nil: null }),
        fc.constantFrom(' ', '  ', '   ')
      )
      .map(([first, second, dash, bracket, gap]) => {
        const parts = [first.part]
        let text = first.written
        if (second) {
          const [joiner, next] = second
          if (Array.isArray(next)) {
            // (a number alone is another of the part before: `Bridge 1a / 1b`)
            const [number, variant] = next
            text += `${joiner}${number}${variant ?? ''}`
            parts.push({ ...first.part, number, variant })
          } else {
            text += `${joiner}${next.written}`
            parts.push(next.part)
          }
        }
        const time = typeof dash === 'object' && dash ? dash.time : null
        const note = typeof dash === 'string' ? dash : null
        if (dash) text += `${gap}-${gap}${time ?? note}`
        if (bracket) text += `${gap}(${bracket})`
        return { text, parts, continues: false, dash: note, bracket, time }
      }),
  }
)

const KEYS = ['G', 'A', 'Bb', 'F#m', 'C#', 'Eb']
const chordArb = fc
  .tuple(
    fc.oneof(
      fc
        .constantFrom(...'ABCDEFG'.split(''))
        .chain(root => fc.constantFrom(root, `${root}#`, `${root}b`)),
      fc.constantFrom('1', '4', '5', 'b7', '#4', '6')
    ),
    fc.constantFrom(
      '',
      'm',
      'maj7',
      '7',
      'sus4',
      'sus',
      '2',
      'add9',
      'm7b5',
      'dim',
      'aug',
      '+',
      '2(no3)',
      '(4)',
      'm7',
      '6',
      '13',
      '7#9'
    ),
    fc.option(fc.constantFrom('/B', '/F#', '/Eb', '/3', '/5'), { nil: '' })
  )
  .map(([root, quality, bass]) => `${root}${quality}${bass}`)

/** A bracket, as written and as it should be read */
type MarkCase = { raw: string; mark: Mark }
const markArb: fc.Arbitrary<MarkCase> = fc.oneof(
  {
    weight: 10,
    arbitrary: chordArb.map(
      (chord): MarkCase => ({
        raw: chord,
        mark: { type: 'chord', chord, optional: false },
      })
    ),
  },
  {
    weight: 2,
    arbitrary: chordArb.map(
      (chord): MarkCase => ({
        raw: `(${chord})`,
        mark: { type: 'chord', chord, optional: true },
      })
    ),
  },
  {
    weight: 1,
    arbitrary: fc.tuple(chordArb, fc.integer({ min: 1, max: 3 })).map(
      ([chord, stars]): MarkCase => ({
        raw: chord + '*'.repeat(stars),
        mark: { type: 'chord', chord, optional: false, footnote: stars },
      })
    ),
  },
  {
    weight: 4,
    arbitrary: fc.constantFrom(
      ...(
        [
          ['|', { type: 'bar' }],
          [' | ', { type: 'bar' }],
          ['||', { type: 'double-bar' }],
          ['||:', { type: 'repeat-start' }],
          [':||', { type: 'repeat-end' }],
          ['.', { type: 'beat' }],
          ['/', { type: 'beat' }],
          ['N.C.', { type: 'no-chord', optional: false }],
          ['NC', { type: 'no-chord', optional: false }],
          ['(N.C.)', { type: 'no-chord', optional: true }],
          ['*', { type: 'footnote', footnote: 1 }],
          ['', { type: 'empty' }],
          ['Ancient of', { type: 'unknown' }],
        ] as const
      ).map(([raw, mark]) => ({ raw, mark: mark as Mark }))
    ),
  }
)

/** Words on a line: no brackets or braces, which are the any-text property's */
const wordsArb = fc.string({
  unit: fc.constantFrom(...'abcxyz,.-’'.split(''), ' ', '  ', 'é', '你', '1'),
  minLength: 1,
  maxLength: 12,
})
const lineArb = fc
  .array(
    fc.oneof(
      wordsArb.map(text => ({ type: 'words' as const, text })),
      markArb.map(each => ({ type: 'mark' as const, ...each }))
    ),
    {
      minLength: 1,
      maxLength: 8,
    }
  )
  .map(pieces => {
    // (a line's ends are trimmed, and words next to words are one piece: the model is made so)
    const merged: ({ type: 'words'; text: string } | { type: 'mark'; raw: string; mark: Mark })[] =
      []
    for (const piece of pieces) {
      const last = merged.at(-1)
      if (piece.type === 'words' && last?.type === 'words') last.text += piece.text
      else merged.push({ ...piece })
    }
    const first = merged[0]
    if (first?.type === 'words') first.text = first.text.trimStart()
    const end = merged.at(-1)
    if (end?.type === 'words') end.text = end.text.trimEnd()
    return merged.filter(piece => piece.type === 'mark' || piece.text)
  })
  .filter(pieces => pieces.length > 0)

const sectionArb = fc.record({
  label: labelArb,
  keychange: fc.option(
    fc.tuple(fc.constantFrom(...KEYS), fc.constantFrom('own line', 'before', 'after')),
    { nil: null }
  ),
  after: fc.option(fc.constantFrom('(first time a cappella)', 'softly', '(x2)'), { nil: null }),
  lines: fc.array(lineArb, { maxLength: 4 }),
})

const chartArb = fc.record({
  head: fc.array(
    fc.tuple(
      fc.constantFrom('title', 'artist', 'key', 'tempo', 'time', 'x_chordless_range'),
      fc.constantFrom('G', 'Song', ' 4/4 ', '72', 'a b')
    ),
    { maxLength: 5 }
  ),
  lead: fc.array(lineArb, { maxLength: 2 }),
  sections: fc.array(sectionArb, { maxLength: 6 }),
  trailer: fc.option(fc.integer({ min: 1, max: 9_999_999 }), { nil: null }),
  layout: fc.record({
    indent: fc.constantFrom('', ' ', '\t', '  '),
    trail: fc.constantFrom('', ' ', '\t'),
    eol: fc.constantFrom('\n', '\r\n'),
    blank: fc.boolean(),
  }),
})
type ChartModel = typeof chartArb extends fc.Arbitrary<infer T> ? T : never

/** The model written as ChordPro, in its layout */
function writeModel(model: ChartModel): string {
  const { indent, trail, eol, blank } = model.layout
  const out: string[] = []
  const line = (text: string) => out.push(indent + text + trail)
  const pieces = (each: ChartModel['lead'][number]) =>
    each.map(piece => (piece.type === 'words' ? piece.text : `[${piece.raw}]`)).join('')
  for (const [name, value] of model.head) line(`{${name}: ${value}}`)
  for (const each of model.lead) line(pieces(each))
  for (const section of model.sections) {
    if (blank) out.push('')
    const label = `{comment: ${section.label.text}}`
    const [key, where] = section.keychange ?? [null, null]
    if (where === 'own line') line(`{keychange: ${key}}`)
    // (a note after the label, or a key change on its line: not both, which would be neither ChordPro nor either)
    if (where === 'before') line(`{keychange: ${key}}${label}`)
    else if (where === 'after') line(`${label} {keychange: ${key}}`)
    else line(section.after ? `${label} ${section.after}` : label)
    for (const each of section.lines) line(pieces(each))
  }
  if (model.trailer !== null) {
    if (blank) out.push('')
    line(`CCLI Song # ${model.trailer}`)
    line('© Words and Music')
  }
  return out.join(eol) + eol
}

test('a chart written from a model is read back as that model', async () => {
  await fc.assert(
    fc.property(chartArb, model => {
      const text = writeModel(model)
      const chart = readChart(text)
      assert.equal(writeChart(chart), text)

      // The directives: the head's and the key changes, in order, their values trimmed
      const changes = model.sections.flatMap(section =>
        section.keychange ? [['keychange', section.keychange[0]]] : []
      )
      assert.deepStrictEqual(
        chart.directives.map(each => [each.name, each.value]),
        [...model.head.map(([name, value]) => [name, value.trim()]), ...changes]
      )

      // The sections: the lead's lines (if any) with no label, then each section's
      const lead = model.lead.length ? 1 : 0
      assert.equal(chart.sections.length, lead + model.sections.length)
      const key = model.head.find(([name]) => name === 'key')?.[1].trim() ?? null
      // (the key change in force at each section; one written before a label goes to the section before too, if that has no
      // lines yet: it is the same text as a change just after that section's label)
      // (a line of nothing but `[]` is no line)
      const hasSomething = (pieces: ChartModel['lead'][number]) =>
        pieces.some(piece => piece.type === 'words' || piece.raw)
      const keyChanges: (string | null)[] = []
      model.sections.forEach((section, i) => {
        keyChanges[i] = section.keychange ? section.keychange[0] : (keyChanges[i - 1] ?? null)
        if (
          section.keychange &&
          section.keychange[1] !== 'after' &&
          i > 0 &&
          !model.sections[i - 1]?.lines.some(hasSomething)
        ) {
          keyChanges[i - 1] = section.keychange[0]
        }
      })
      const changed = (i: number) => keyChanges[i] ?? null
      if (lead) assert.equal(chart.sections[0]?.label, null)
      model.sections.forEach((section, i) => {
        const read = chart.sections[lead + i]
        assert.ok(read?.label)
        const after =
          section.keychange && section.keychange[1] !== 'own line' ? null : section.after
        const said = after?.replace(/^\((.*)\)$/, '$1') ?? null
        const note =
          [section.label.dash, section.label.bracket, said].filter(Boolean).join('; ') || null
        assert.deepStrictEqual(
          { ...read.label },
          {
            text: section.label.text,
            parts: section.label.parts,
            note: section.label.continues ? said : note,
            time: section.label.time,
            together: /\btogether\b/.test(note ?? '') && !section.label.continues,
            continues: section.label.continues,
          },
          section.label.text
        )
        assert.equal(read.after, after)
        assert.equal(read.key, changed(i) ?? key)
        assert.equal(read.keyChange, changed(i))
      })

      // The lines: each kept in its section, its pieces as modelled, sung where it has words
      const modelled = [
        ...(lead ? [model.lead] : []),
        ...model.sections.map(section => section.lines),
      ]
      chart.sections.forEach((section, i) => {
        const lines = modelled[i] ?? []
        assert.deepStrictEqual(
          section.lines.map(each => each.pieces),
          lines
        )
        assert.deepStrictEqual(
          section.lines.map(each => each.kind),
          lines.map(pieces =>
            pieces.some(piece => piece.type === 'words' && /[\p{L}\p{N}]/u.test(piece.text))
              ? 'sung'
              : 'bars'
          )
        )
      })

      assert.deepStrictEqual(
        chart.trailer,
        model.trailer === null ? [] : [`CCLI Song # ${model.trailer}`, '© Words and Music']
      )
      assert.equal(chart.ccliSongNumber, model.trailer === null ? null : String(model.trailer))

      // And in the app's shape: what ChordProParser reads
      assert.deepStrictEqual(toParsedChart(chart), new ChordProParser().parse(text))
    }),
    params
  )
})

test('what holds for any text: sections hold every line before the trailer, in order, and nothing else', async () => {
  await fc.assert(
    fc.property(fc.oneof(chordproish, chartArb.map(writeModel)), text => {
      const chart = readChart(text)
      const content = chart.source.flatMap((line, i) => (line.type === 'content' ? [i] : []))
      assert.deepStrictEqual(
        chart.sections.flatMap(section => section.lines.map(line => line.source)),
        content
      )
      for (const section of chart.sections) {
        if (section.source === null) {
          // (only the first section, with the lines before any label, has none)
          assert.equal(section, chart.sections[0])
          continue
        }
        const line = chart.source[section.source]
        assert.ok(
          line?.type === 'directives' &&
            line.parts.some(part => part.type === 'directive' && part.name === 'comment')
        )
      }
      chart.source.forEach(line => {
        if (line.type !== 'content') return
        // (words are one piece where they meet, and a bracket's text holds no bracket)
        line.pieces.forEach((piece, i) => {
          if (piece.type === 'words') assert.notEqual(line.pieces[i + 1]?.type, 'words')
          else assert.ok(!/[[\]]/.test(piece.raw))
        })
        assert.equal(
          line.indent +
            line.pieces
              .map(piece => (piece.type === 'words' ? piece.text : `[${piece.raw}]`))
              .join('') +
            line.trail ===
            '',
          false
        )
      })
      const firstTrailer = chart.source.findIndex(line => line.type === 'trailer')
      if (firstTrailer >= 0) {
        assert.ok(
          chart.source
            .slice(firstTrailer)
            .every(line => line.type === 'trailer' || line.type === 'blank')
        )
        assert.ok(content.every(i => i < firstTrailer))
      }
    }),
    params
  )
})

test('a chord is a chord the transposer can move, and back', async () => {
  await fc.assert(
    fc.property(chordArb, fc.integer({ min: -11, max: 11 }), (chord, semitones) => {
      fc.pre(!/^[#b]?[1-7]/.test(chord))
      const mark = readMark(chord)
      assert.equal(mark.type, 'chord')
      const moved = transposeChordBySemitones(chord, semitones)
      assert.equal(moved.valid, true)
      assert.equal(readMark(moved.chord).type, 'chord', moved.chord)
      const back = transposeChordBySemitones(moved.chord, -semitones)
      assert.equal(
        noteToSemitone(parseChord(back.chord).root as string),
        noteToSemitone(parseChord(chord).root as string)
      )
    }),
    params
  )
})

test('words are not a chord: a bracket with a space between letters, or a letter no chord has', async () => {
  await fc.assert(
    fc.property(
      chordArb,
      fc.oneof(
        fc.constantFrom(' of', ' the', 'ncient', 'lleluia', 'h', 'x', 'q'),
        fc.constant(' ')
      ),
      fc.string({ unit: fc.constantFrom(...'abcxyz'.split('')), minLength: 1, maxLength: 4 }),
      (chord, joint, more) => {
        assert.equal(readMark(`${chord.replace(/\/.*$/, '')}${joint}${more}`).type, 'unknown')
      }
    ),
    params
  )
})

test('a section says which part of a lead sheet it was made from; anything but a bar and a row says nothing', () => {
  const partOf = (value: string) =>
    readChart(`{comment: VERSE}\n{x_chordless_part: ${value}}\n[C]Holy`).sections[0]?.part
  assert.deepEqual(partOf('12/2'), { bar: 12, row: 2 })
  for (const value of ['', '12', '0/1', '1/0', '1/2/3', '-1/1', 'a/b'])
    assert.equal(partOf(value), undefined)
})
