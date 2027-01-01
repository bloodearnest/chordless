/**
 * The ChordPro parser (src/js/chart/parser.ts), over generated charts (see "Property tests" in docs/TESTING.md). The oracle is
 * a model: a chart's directives, sections (a label, a note beside it) and lines of chords and words are generated, written
 * as ChordPro here, and must be read back as they were, however the file is laid out (Windows or old Mac line ends, blank lines,
 * indentation). And for any text at all: it is read without an error, and a line's words are its text without its chords.
 *
 * Seeded, so every run is the same. To look further:
 *   CHORDLESS_FUZZ_RUNS=20000 CHORDLESS_FUZZ_SEED=$RANDOM just test-node tests/parser.node.test.ts
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as fc from 'fast-check'
import { ChordProParser } from '../src/js/chart/parser.ts'
import type { ChartSection, ParsedChart } from '../src/js/data-types.ts'

const params = {
  numRuns: Number(process.env.CHORDLESS_FUZZ_RUNS ?? 500),
  seed: Number(process.env.CHORDLESS_FUZZ_SEED ?? 20261211),
}

const parse = (text: string) => new ChordProParser().parse(text)

/** Text on one line: letters of any kind, punctuation, single spaces inside it */
const words = (chars: string[], options: { minLength?: number; maxLength?: number } = {}) =>
  fc
    .string({
      unit: fc.oneof(
        { weight: 8, arbitrary: fc.constantFrom(...'abcxyzéü’ʼ—'.split(''), 'ā', '😀', '你') },
        { weight: 2, arbitrary: fc.constant(' ') },
        { weight: 1, arbitrary: fc.constantFrom(...chars) }
      ),
      ...options,
    })
    .map(text => text.replace(/ {2,}/g, ' '))
const trimmed = (arb: fc.Arbitrary<string>) => arb.map(text => text.trim())

const CHORDS = ['G', 'C', 'D/F#', 'Em7', 'Bbmaj7', 'F#m', 'Asus4', 'C2', 'N.C.', '|', 'E♭', 'G/B']
const KEYS = ['G', 'D', 'Bb', 'F#m', 'Eb', 'C#m']

/** A line of the model: segments, each with a chord but perhaps the first */
const lineArb = fc
  .tuple(
    fc.option(trimmed(words(['(', ')', ',', '.', ']', '-'], { minLength: 1, maxLength: 10 }))),
    fc.array(
      fc.record({
        chord: fc.constantFrom(...CHORDS),
        lyrics: words(['(', ')', ',', '-', ']'], { maxLength: 10 }),
      }),
      { maxLength: 5 }
    )
  )
  .map(([lead, rest]) => {
    // (fast-check's objects have no prototype: the parser's do)
    const segments = [
      ...(lead ? [{ chord: '', lyrics: lead }] : []),
      ...rest.map(each => ({ ...each })),
    ]
    // (a line's ends are trimmed: so are the model's)
    const first = segments[0]
    if (first && !first.chord) first.lyrics = first.lyrics.trimStart()
    const last = segments[segments.length - 1]
    if (last) last.lyrics = last.lyrics.trimEnd()
    return { segments: segments.filter(each => each.chord || each.lyrics) }
  })
  .filter(
    line =>
      line.segments.length > 0 &&
      !line.segments
        .map(s => s.lyrics)
        .join('')
        .startsWith('CCLI Song #')
  )

/** A label, or a note beside one: no braces, and no space at either end */
const labelArb = trimmed(words(['(', ')', ':', '1', '2', 'x'], { maxLength: 20 }))
const sectionArb = fc.record({
  label: labelArb,
  note: fc.option(
    trimmed(words(['(', ')', 'x', '2'], { minLength: 1, maxLength: 20 })).filter(Boolean),
    {
      nil: undefined,
    }
  ),
  // (a section with no lines is a label a person typed: kept, wherever it is)
  lines: fc.array(lineArb, { maxLength: 5 }),
})
const metadataArb = fc.record(
  {
    title: trimmed(words(['(', ')', ',', ':'], { maxLength: 30 })),
    artist: trimmed(words([',', '&'], { maxLength: 30 })),
    tempo: fc.integer({ min: 40, max: 200 }).map(String),
    time: fc.constantFrom('4/4', '3/4', '6/8'),
    copyright: trimmed(words(['©', ',', '(', ')'], { maxLength: 30 })),
  },
  { requiredKeys: [] }
)
const chartArb = fc.record({
  metadata: metadataArb,
  sections: fc.array(sectionArb, { minLength: 1, maxLength: 5 }),
})

type Model = {
  metadata: Record<string, string>
  sections: (Omit<ChartSection, 'type'> & { note?: string })[]
}

/** How a file is laid out: line ends, blank lines between sections, indentation */
const layoutArb = fc.record({
  end: fc.constantFrom('\n', '\r\n', '\r'),
  blanks: fc.nat({ max: 2 }),
  indent: fc.constantFrom('', ' ', '\t'),
})

function write(model: Model, layout: { end: string; blanks: number; indent: string }): string {
  const lines: string[] = []
  for (const [key, value] of Object.entries(model.metadata)) lines.push(`{${key}: ${value}}`)
  for (const section of model.sections) {
    for (let n = 0; n < layout.blanks; n++) lines.push('')
    lines.push(`{comment: ${section.label}}${section.note ? ` ${section.note}` : ''}`)
    for (const line of section.lines)
      lines.push(
        layout.indent + line.segments.map(s => (s.chord ? `[${s.chord}]` : '') + s.lyrics).join('')
      )
  }
  return lines.join(layout.end)
}

const expected = (model: Model): ParsedChart => ({
  metadata: { ...model.metadata },
  sections: model.sections.map(section => ({
    type: 'section',
    label: section.label,
    ...(section.note ? { note: section.note } : {}),
    lines: section.lines,
  })),
})

test('a chart written as ChordPro is read back as it was, however the file is laid out', async () => {
  await fc.assert(
    fc.property(chartArb, layoutArb, (model, layout) => {
      const text = write(model as Model, layout)
      assert.deepEqual(parse(text), expected(model as Model))
    }),
    params
  )
})

test('a key does not change the chords written in it', async () => {
  await fc.assert(
    fc.property(chartArb, fc.constantFrom(...KEYS), (model, key) => {
      const withKey = { ...model, metadata: { ...model.metadata, key } } as Model
      assert.deepEqual(
        parse(write(withKey, { end: '\n', blanks: 1, indent: '' })),
        expected(withKey)
      )
    }),
    params
  )
})

test('any text is read without an error, and nothing on a line is lost or added but its brackets and spaces', async () => {
  const anyText = fc.string({
    unit: fc.oneof(
      { weight: 4, arbitrary: fc.constantFrom('a', 'b', ' ', '  ', 'é') },
      { weight: 2, arbitrary: fc.constantFrom('[G]', '[', ']', '[]') },
      {
        weight: 1,
        arbitrary: fc.constantFrom(
          '{',
          '}',
          ':',
          '\n',
          '\r',
          '\r\n',
          '#',
          'CCLI Song # 1',
          '{comment:'
        ),
      }
    ),
    maxLength: 120,
  })
  const bare = (text: string) => text.replace(/[[\]\s]/g, '')
  await fc.assert(
    fc.property(anyText, text => {
      const chart = parse(text)
      const lines = chart.sections.flatMap(section => section.lines)
      const read = lines.map(line => line.segments.map(s => s.chord + s.lyrics).join(''))
      for (const line of lines) {
        assert.ok(line.segments.length > 0, 'no empty line')
        // (within a segment: one that ends in a space can come before one that begins with one)
        for (const segment of line.segments) assert.doesNotMatch(segment.lyrics, / {2}/)
      }
      // (the lines that are not directives, a label or the CCLI trailer, as the parser takes them)
      const all = text.split(/\r\n?|\n/)
      const trailer = all.findIndex(line => line.trim().startsWith('CCLI Song #'))
      const body = (trailer < 0 ? all : all.slice(0, trailer))
        .map(line => line.trim())
        .filter(
          line =>
            line.replace(/\[\]/g, '') &&
            !(line.startsWith('{') && line.endsWith('}')) &&
            !/^\{comment:[^}]*\}\s*\S/.test(line)
        )
      assert.deepEqual(read.map(bare), body.map(bare))
    }),
    params
  )
})

test('a [ that is not closed is words, an empty chord alone is no line, any line end is one, and a last empty section is kept', () => {
  // (found by the properties above: the rest of the line was a chord; "[]" was a line with nothing in it; the \r of an old
  // Mac was not a line end; a last label with no lines was dropped)
  assert.deepEqual(parse('{comment: Verse}\nHoly [x2 [G]God').sections[0]?.lines, [
    {
      segments: [
        { chord: '', lyrics: 'Holy [x2 ' },
        { chord: 'G', lyrics: 'God' },
      ],
    },
  ])
  assert.deepEqual(parse('{comment: Verse}\r[G]Holy\r[]\r').sections[0]?.lines, [
    { segments: [{ chord: 'G', lyrics: 'Holy' }] },
  ])
  assert.deepEqual(parse('{comment: Verse}\nHoly [x2').sections[0]?.lines, [
    { segments: [{ chord: '', lyrics: 'Holy [x2' }] },
  ])
  assert.deepEqual(
    parse('{comment: Verse}\n[G]Holy\n{comment: Interlude}\n{comment: Outro}').sections.map(
      s => s.label
    ),
    ['Verse', 'Interlude', 'Outro']
  )
})

test('SongSelect notes beside the first and later sections stay out of the lyrics', () => {
  const { sections } = parse(
    '{title: Washed}\n{key: G}\n\n{comment: Chorus} (first time a cappella)\nI’ve been [G]washed in the water\n\n{comment: Verse 1}\nI’m [G/B]clean\n\n{comment: Chorus} (all)\n[G]Washed'
  )
  assert.deepEqual(
    sections.map(({ label, note, lines }) => [
      label,
      note,
      lines.map(line => line.segments.map(segment => segment.lyrics).join('')),
    ]),
    [
      ['Chorus', '(first time a cappella)', ['I’ve been washed in the water']],
      ['Verse 1', undefined, ['I’m clean']],
      ['Chorus', '(all)', ['Washed']],
    ]
  )
})

test('a line of two directives is read as both: a label is not lost to a key change, nor shown as its note', () => {
  const chart = parse(
    [
      '{key: C}',
      '{comment: Verse 1}',
      '[C]One',
      '{keychange: D}{comment: Verse 2}',
      '[D]Two',
      '{comment: Chorus} {keychange: E}',
      '[E]Three',
    ].join('\n')
  )
  assert.deepEqual(
    chart.sections.map(section => [section.label, section.note, section.key]),
    [
      ['Verse 1', undefined, undefined],
      ['Verse 2', undefined, 'D'],
      ['Chorus', undefined, 'E'],
    ]
  )
  assert.equal(chart.metadata.key, 'C')
})

test('a key change is the key of the sections after it, wherever it is written', async () => {
  await fc.assert(
    fc.property(
      fc.array(
        fc.record({
          change: fc.option(fc.constantFrom('D', 'Eb', 'F#m'), { nil: null }),
          where: fc.constantFrom('before', 'on the label', 'after the label'),
          lines: fc.integer({ min: 0, max: 2 }),
        }),
        { minLength: 1, maxLength: 6 }
      ),
      sections => {
        const text: string[] = ['{key: C}']
        sections.forEach(({ change, where, lines }, i) => {
          const label = `{comment: Verse ${i + 1}}`
          if (change && where === 'before') text.push(`{keychange: ${change}}`, label)
          else if (change && where === 'on the label') text.push(`${label} {keychange: ${change}}`)
          else if (change) text.push(label, `{keychange: ${change}}`)
          else text.push(label)
          for (let line = 0; line < lines; line++) text.push('[C]Words')
        })
        let key: string | undefined
        const expected = sections.map(({ change }) => {
          if (change) key = change
          return key
        })
        // (a change just before a label, after a section with no lines, reads as that section's too: the text is the same as a
        // change just after its label. It has no chords to move)
        sections.forEach(({ change, where }, i) => {
          if (change && where === 'before' && i > 0 && !sections[i - 1]?.lines)
            expected[i - 1] = change
        })
        assert.deepEqual(
          parse(text.join('\n')).sections.map(section => section.key),
          expected
        )
      }
    ),
    params
  )
})

test('Nashville numbers after a key change count from the new key', () => {
  const chart = parse(
    '{key: C}\n{comment: Verse}\n[1]One [4]two\n{keychange: D}{comment: Chorus}\n[1]Three [5]four\n'
  )
  assert.deepEqual(
    chart.sections.map(section => section.lines[0]?.segments.map(segment => segment.chord)),
    [
      ['C', 'F'],
      ['D', 'A'],
    ]
  )
})

test('a key change before any label is the key of the lines before one, and a directive with no value is passed over', () => {
  const chart = parse(
    '{key: C}\n{keychange: D}\n[D]Before any label\n{soc}{eoc}\n{comment: Verse}\n[D]One\n'
  )
  assert.deepEqual(
    chart.sections.map(section => [section.label, section.key]),
    [
      [null, 'D'],
      ['Verse', 'D'],
    ]
  )
  assert.equal(chart.metadata.soc, undefined)
})

test('a section whose words are not the song’s says so itself, and the song does not', () => {
  const chart = parse(
    '{x_chordless_chords_only: yes}\n{comment: Verse}\nHoly\n{comment: Solo}\n{x_chordless_chords_only: yes}\n[C]Oh\n{comment: Outro}\n{x_chordless_chords_only: no}\nAmen'
  )
  assert.deepEqual(
    chart.sections.map(section => [section.label, section.chordsOnly]),
    [
      ['Verse', undefined],
      ['Solo', true],
      ['Outro', undefined],
    ]
  )
  assert.equal('x_chordless_chords_only' in chart.metadata, false)
})

test('the part of a lead sheet a section was made from is the section’s, and no part of what is shown', () => {
  const made = parse('{comment: VERSE}\n{x_chordless_part: 1/1}\n[C]Holy')
  const plain = parse('{comment: VERSE}\n[C]Holy')
  const [verse] = plain.sections
  assert.deepEqual(made, { ...plain, sections: [{ ...verse, part: { bar: 1, row: 1 } }] })
  assert.deepEqual(parse('{comment: VERSE}\n{x_chordless_part: no}\n[C]Holy'), plain)
})
