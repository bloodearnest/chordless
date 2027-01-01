/**
 * Binding a lead sheet to a song's form (src/js/chart/form-binding.ts, `docs/RECONCILE.md`). A song is generated (sections of each
 * kind, numbered, lettered, each with words of its own), and both a chart and a sheet are made from it, so the right binding is
 * known. With the sheet boxed by the chart's names, by none, or with verses under one box a row each, every part binds, sure, to
 * the section it is; a box named for one section with another's words under it is put to a person, never bound sure to the name.
 *
 * Seeded, so every run is the same. To look further:
 *   CHORDLESS_FUZZ_RUNS=20000 CHORDLESS_FUZZ_SEED=$RANDOM just test-node tests/form-binding.node.test.ts
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as fc from 'fast-check'
import { readChart } from '../src/js/chart/chart-read.ts'
import { bindMade, bindSheet, unbound } from '../src/js/chart/form-binding.ts'
import { boxLabel } from '../src/js/chart/section-label.ts'
import { chartForm } from '../src/js/chart/song-form.ts'
import type { ScoreMeasure } from '../src/js/score/score.ts'
import { bar, melodyOf, note } from './score-build.ts'

const params = {
  numRuns: Number(process.env.CHORDLESS_FUZZ_RUNS ?? 300),
  seed: Number(process.env.CHORDLESS_FUZZ_SEED ?? 20261221),
}

const NAMES = {
  verse: 'Verse',
  'pre-chorus': 'Pre-Chorus',
  chorus: 'Chorus',
  bridge: 'Bridge',
  tag: 'Tag',
} as const
type Kind = keyof typeof NAMES
const LETTERS = 'bcdfghjklmnpqrstvwz'

/** A song: its sections, each once by kind, number and letter, with words no other section has */
const songArb = fc
  .uniqueArray(
    fc.record({
      kind: fc.constantFrom(...(Object.keys(NAMES) as Kind[])),
      number: fc.option(fc.integer({ min: 1, max: 4 }), { nil: null }),
      letter: fc.option(fc.constantFrom('a', 'b'), { nil: null }),
      length: fc.integer({ min: 4, max: 9 }),
    }),
    {
      minLength: 1,
      maxLength: 7,
      selector: section => `${section.kind}${section.number ?? ''}`,
    }
  )
  .map(sections =>
    sections.map((section, i) => ({
      ...section,
      letter: section.number === null ? null : section.letter,
      // (words of its own: a syllable for the section, one for the word)
      words: Array.from({ length: section.length }, (_, k) => `${LETTERS[i]}a${LETTERS[k]}o`),
    }))
  )
type Song = typeof songArb extends fc.Arbitrary<infer T> ? T : never
type Section = Song[number]

const labelOf = (section: Section) =>
  `${NAMES[section.kind]}${section.number === null ? '' : ` ${section.number}${section.letter ?? ''}`}`
const chartOf = (song: Song) =>
  readChart(
    song.map(section => `{comment: ${labelOf(section)}}\n[G]${section.words.join(' ')}`).join('\n')
  )

/** A box of the sheet: its name, and the rows of words under its notes (one note a word, three to a bar) */
function box(name: string | null, rows: string[][]): ScoreMeasure[] {
  const length = Math.max(...rows.map(row => row.length))
  const notes = Array.from({ length }, (_, k) =>
    note('C', 4, { syllables: rows.map(row => row[k] ?? '') })
  )
  const measures: ScoreMeasure[] = []
  for (let k = 0; k < Math.max(notes.length, 9); k += 3) measures.push(bar(notes.slice(k, k + 3)))
  if (name && measures[0]) measures[0] = { ...measures[0], section: name }
  return measures
}

const sheetOf = (boxes: ScoreMeasure[][]) => melodyOf('Song', boxes.flat())

test('a sheet boxed by the chart’s names binds every part, sure, to the section it is', async () => {
  await fc.assert(
    fc.property(songArb, fc.constantFrom('as', 'upper'), (song, written) => {
      const chart = chartOf(song)
      const form = chartForm(chart)
      const name = (section: Section) =>
        written === 'upper' ? labelOf(section).toUpperCase() : labelOf(section)
      const bindings = bindSheet(
        chart,
        form,
        sheetOf(song.map(section => box(name(section), [section.words])))
      )
      assert.deepStrictEqual(
        bindings.map(binding => [
          binding.box,
          binding.section,
          binding.variant,
          binding.sure,
          binding.by,
        ]),
        song.map((_, i) => [i, form.written[i]?.section, form.written[i]?.variant, true, 'name'])
      )
      assert.deepStrictEqual(unbound(form, bindings), [])
    }),
    params
  )
})

test('a sheet with no names binds every part by its words, sure, and every other section within it', async () => {
  await fc.assert(
    fc.property(songArb, song => {
      const chart = chartOf(song)
      const form = chartForm(chart)
      const bindings = bindSheet(
        chart,
        form,
        sheetOf(song.map(section => box(null, [section.words])))
      )
      // (with no names, the sheet is one box, every section's words in it)
      assert.equal(bindings.filter(binding => binding.by !== 'within').length, 1)
      assert.deepEqual(unbound(form, bindings), [])
      const [only] = song
      if (song.length === 1 && only) {
        assert.equal(bindings[0]?.section, form.written[0]?.section)
        assert.equal(bindings[0]?.sure, true)
      }
    }),
    params
  )
  // (and boxes named nothing the chart has are bound by their words)
  await fc.assert(
    fc.property(songArb, song => {
      const chart = chartOf(song)
      const form = chartForm(chart)
      const bindings = bindSheet(
        chart,
        form,
        sheetOf(song.map((section, i) => box(`PART ${i + 1}`, [section.words])))
      )
      assert.deepStrictEqual(
        bindings.map(binding => [binding.section, binding.variant, binding.sure, binding.by]),
        song.map((_, i) => [form.written[i]?.section, form.written[i]?.variant, true, 'words'])
      )
    }),
    params
  )
})

test('verses under one box, a row each, bind a row to each verse', async () => {
  await fc.assert(
    fc.property(
      fc.integer({ min: 2, max: 4 }),
      fc.constantFrom('VERSE', 'VERSE 1 & 2', 'VERSE 1 - 4', 'VERSE 1, 2 & 3'),
      (count, name) => {
        const song: Song = Array.from({ length: count }, (_, i) => ({
          kind: 'verse' as const,
          number: i + 1,
          letter: null,
          length: 5,
          words: Array.from({ length: 5 }, (_, k) => `${LETTERS[i]}a${LETTERS[k]}o`),
        }))
        const named = boxLabel(name).parts.length
        // (as many rows as the box names, or all the verses under a plain VERSE)
        const rows = name === 'VERSE' ? count : Math.min(count, named)
        const chart = chartOf(song)
        const form = chartForm(chart)
        const bindings = bindSheet(
          chart,
          form,
          sheetOf([
            box(
              name,
              song.slice(0, rows).map(section => section.words)
            ),
          ])
        )
        assert.deepStrictEqual(
          bindings.map(binding => [binding.row, binding.section, binding.sure]),
          song.slice(0, rows).map((_, i) => [i, `verse-${i + 1}`, true])
        )
      }
    ),
    params
  )
})

test('a box named for one section with another’s words under it is a question, never bound sure to its name', async () => {
  await fc.assert(
    fc.property(
      songArb.filter(song => song.length >= 2),
      fc.nat(),
      fc.nat(),
      (song, x, y) => {
        const [i, j] = [x % song.length, y % song.length]
        fc.pre(i !== j)
        const chart = chartOf(song)
        const form = chartForm(chart)
        const named = song[i] as Section
        const words = (song[j] as Section).words
        const bindings = bindSheet(
          chart,
          form,
          sheetOf([box(labelOf(named).toUpperCase(), [words])])
        )
        const [binding] = bindings
        assert.ok(binding)
        assert.ok(
          !(binding.sure && binding.section === form.written[i]?.section),
          JSON.stringify(binding)
        )
      }
    ),
    params
  )
})

test('an unnamed first box of a bar or two leads into the box after it; longer, with no words, it is the intro', () => {
  const song: Song = [
    { kind: 'verse', number: 1, letter: null, length: 4, words: ['baco', 'bado', 'bafo', 'bago'] },
  ]
  const chart = readChart('{comment: Intro}\n[G] [C]\n{comment: Verse 1}\n[G]baco bado bafo bago')
  const form = chartForm(chart)
  const [verse] = song
  assert.ok(verse)
  const leadIn = [bar([note('C')])]
  const lead = bindSheet(chart, form, sheetOf([leadIn, box('VERSE 1', [verse.words])]))
  assert.deepStrictEqual(
    lead.map(binding => [binding.by, binding.section, binding.sure]),
    [
      ['lead-in', 'verse-1', true],
      ['name', 'verse-1', true],
    ]
  )
  const intro = [bar([note('C')]), bar([note('D')]), bar([note('E')]), bar([note('F')])]
  const withIntro = bindSheet(chart, form, sheetOf([intro, box('VERSE 1', [verse.words])]))
  assert.deepStrictEqual(
    withIntro.map(binding => [binding.by, binding.section]),
    [
      ['intro', 'intro'],
      ['name', 'verse-1'],
    ]
  )
  // (and with no intro in the chart, one only the sheet has)
  const chartNoIntro = readChart('{comment: Verse 1}\n[G]baco bado bafo bago')
  const sheetOnly = bindSheet(
    chartNoIntro,
    chartForm(chartNoIntro),
    sheetOf([intro, box('VERSE 1', [verse.words])])
  )
  assert.deepStrictEqual(sheetOnly[0], {
    box: 0,
    row: 0,
    section: null,
    variant: null,
    by: 'intro',
    sure: true,
    score: 0,
  })
})

test('two rows of other words sure of one verse are both put to a person', () => {
  const chart = readChart(
    '{comment: Verse 1}\n[G]baco bado bafo bago\n{comment: Verse 2}\n[G]caco cado cafo cago'
  )
  const form = chartForm(chart)
  // (a box named VERSE 1 with Verse 2's words in its second row)
  const bindings = bindSheet(
    chart,
    form,
    sheetOf([
      box('VERSE 1', [
        ['baco', 'bado', 'bafo', 'bago'],
        ['zuzo', 'zuzu', 'zozo', 'zaza'],
      ]),
    ])
  )
  assert.deepStrictEqual(
    bindings.map(binding => [binding.row, binding.section, binding.sure]),
    [
      [0, 'verse-1', false],
      [1, 'verse-1', false],
    ]
  )
})

test('a lettered box is the variant of that letter, where the words cannot tell the variants apart', () => {
  // (Chorus 1a and 1b: the same words, other chords)
  const chart = readChart(
    '{comment: Chorus 1a}\n[G]baco bado bafo bago\n{comment: Chorus 1b}\n[Em]baco bado bafo bago'
  )
  const form = chartForm(chart)
  for (const [name, variant] of [
    ['CHORUS 1A', 0],
    ['CHORUS 1b', 1],
  ] as const) {
    const [binding] = bindSheet(
      chart,
      form,
      sheetOf([box(name, [['baco', 'bado', 'bafo', 'bago']])])
    )
    assert.deepStrictEqual(
      [binding?.section, binding?.variant, binding?.sure],
      ['chorus-1', variant, true],
      name
    )
  }
})

test('a box with no words is bound by its name, and with no name the chart has, it is a question', () => {
  const chart = readChart(
    '{comment: Verse 1}\n[G]baco bado bafo bago\n{comment: Instrumental}\n[|] [G] [|] [C] [|]'
  )
  const form = chartForm(chart)
  const words = box('VERSE 1', [['baco', 'bado', 'bafo', 'bago']])
  const empty = (name: string) =>
    [1, 2, 3].map(n => bar([note('C')], { number: n, section: n === 1 ? name : null }))
  const bindings = bindSheet(
    chart,
    form,
    sheetOf([words, empty('INSTRUMENTAL'), empty('SOLO SPOT')])
  )
  assert.deepStrictEqual(
    bindings.map(binding => [binding.by, binding.section, binding.sure]),
    [
      ['name', 'verse-1', true],
      ['name', 'instrumental', true],
      ['none', null, false],
    ]
  )
})

test('an instrumental that the sheet goes on from into a section it did not box is the instrumental, and that section is within it', () => {
  const chart = readChart(
    '{comment: Verse 1}\n[G]baco bado bafo bago\n{comment: Instrumental}\n[|] [G] [|]\n{comment: Bridge}\n[C]caco cado cafo cago'
  )
  const form = chartForm(chart)
  const quiet = [1, 2, 3].map(n => bar([note('C')], { number: n }))
  // (the INSTRUMENTAL box: three bars with no words, then the bridge's words, with no BRIDGE box)
  const instrumental = [
    { ...(quiet[0] as ScoreMeasure), section: 'INSTRUMENTAL' },
    ...quiet.slice(1),
    ...box(null, [['caco', 'cado', 'cafo', 'cago']]),
  ]
  const bindings = bindSheet(
    chart,
    form,
    sheetOf([box('VERSE 1', [['baco', 'bado', 'bafo', 'bago']]), instrumental])
  )
  assert.deepStrictEqual(
    bindings.map(binding => [binding.section, binding.by, binding.sure]),
    [
      ['verse-1', 'name', true],
      ['instrumental', 'name', true],
      ['bridge', 'within', true],
    ]
  )
})

test('a pickup in a box’s last bar, the next section’s first words, does not call its name in question', () => {
  const chart = readChart(
    '{comment: Verse 1}\n[G]baco bado bafo bago\n{comment: Bridge}\n[C]caco cado cafo cago'
  )
  const form = chartForm(chart)
  // (VERSE 1, with the bridge's first words under its last bar)
  const verse = [
    ...box('VERSE 1', [['baco', 'bado', 'bafo']]),
    bar(['caco', 'cado', 'cafo', 'cago'].map(word => note('C', 4, { syllables: [word] }))),
  ]
  const [binding] = bindSheet(chart, form, sheetOf([verse]))
  assert.deepStrictEqual([binding?.section, binding?.sure], ['verse-1', true])
})

test('a box whose words fit its name well enough is its name’s, if another section’s fit them better', () => {
  // (Worthy Of It All: the chart's Interlude 1 starts with "Singing", a pickup into it on the sheet, so the sheet's box is only
  // its "oh"s: Interlude 2, all "oh"s, fits them better)
  const chart = readChart(
    '{comment: Interlude 1}\n[G]singing oh oh oh\n{comment: Interlude 2}\n[C]oh oh oh oh oh oh'
  )
  const form = chartForm(chart)
  const [binding] = bindSheet(chart, form, sheetOf([box('INTERLUDE 1', [['oh', 'oh', 'oh']])]))
  assert.deepStrictEqual([binding?.section, binding?.sure], ['interlude-1', true])
})

test('a section the chart does not have, with only a pickup in its last bar, is the sheet’s own', () => {
  // (When I Survey: a chart with no Turnaround, a sheet with a TURNAROUND whose last bar has the next verse's first words)
  const chart = readChart(
    '{comment: Verse 1}\n[G]baco bado bafo bago\n{comment: Verse 2}\n[G]caco cado cafo cago'
  )
  const form = chartForm(chart)
  const quiet = [1, 2, 3].map(n => bar([note('C')], { number: n }))
  const turnaround = [
    { ...(quiet[0] as ScoreMeasure), section: 'TURNAROUND' },
    ...quiet.slice(1),
    bar(['caco', 'cado', 'cafo'].map(word => note('C', 4, { syllables: [word] }))),
  ]
  const bindings = bindSheet(
    chart,
    form,
    sheetOf([
      box('VERSE 1', [['baco', 'bado', 'bafo', 'bago']]),
      turnaround,
      box('VERSE 2', [['caco', 'cado', 'cafo', 'cago']]),
    ])
  )
  assert.deepStrictEqual(bindings[1], {
    box: 1,
    row: 0,
    section: null,
    variant: null,
    by: 'name',
    sure: true,
    score: 0,
  })
})

test('a tempo mark read as a box’s name is no name: a bar of it before the first box is a lead-in', () => {
  const chart = readChart('{comment: Verse 1}\n[G]baco bado bafo bago')
  const form = chartForm(chart)
  const pickup = [bar([note('C', 4, { syllables: ['baco'] })], { section: '텞 =74' })]
  const [lead] = bindSheet(
    chart,
    form,
    sheetOf([pickup, box('VERSE 1', [['baco', 'bado', 'bafo', 'bago']])])
  )
  assert.deepStrictEqual([lead?.by, lead?.section, lead?.sure], ['lead-in', 'verse-1', true])
})

test('a box’s name is weighed against its first time through: not its 2nd-time bar, which may be another section’s words', () => {
  // (Awesome God: the INSTRUMENTAL's 1st-time bar is the pickup to Verse 2, its 2nd-time bar the chorus's last line into the Ending)
  const chart = readChart(
    '{comment: Verse 1}\n[G]baco bado bafo bago\n{comment: Instrumental}\n[|] [G] [|]\n{comment: Ending}\n[C]caco cado cafo cago cajo calo'
  )
  const form = chartForm(chart)
  const sung = (...words: string[]) => words.map(word => note('C', 4, { syllables: [word] }))
  const instrumental: ScoreMeasure[] = [
    bar(sung('oh'), { section: 'INSTRUMENTAL', repeatStart: true }),
    bar([note('C')]),
    bar(sung('baco', 'bado'), {
      barline: 'repeat-end',
      ending: { label: '1', start: true, stop: true, closed: true },
    }),
    bar(sung('caco', 'cado', 'cafo', 'cago'), {
      ending: { label: '2', start: true, stop: true, closed: false },
    }),
    bar(sung('cajo', 'calo')),
  ]
  const bindings = bindSheet(
    chart,
    form,
    sheetOf([box('VERSE 1', [['baco', 'bado', 'bafo', 'bago']]), instrumental])
  )
  // (and the Ending, which this sheet does not box, is within the 2nd-time bar)
  assert.deepStrictEqual(
    bindings.map(binding => [binding.section, binding.by, binding.sure]),
    [
      ['verse-1', 'name', true],
      ['instrumental', 'name', true],
      ['ending', 'within', true],
    ]
  )
})

test('rows under a box named for one section: another of its kind, its halves, or a few words for a bar of it', () => {
  const chart = readChart(
    [
      '{comment: Verse 1}',
      '[G]baco bado bafo bago baho bajo bako balo',
      '{comment: Chorus 1}',
      '[C]caco cado cafo cago',
      '{comment: Chorus 2}',
      '[C]caco cado dafo dago',
      '{comment: Verse 2}',
      '[G]faco fado fafo fago faho fajo fako falo famo fano',
    ].join('\n')
  )
  const form = chartForm(chart)
  const bound = (boxes: ScoreMeasure[][]) =>
    bindSheet(chart, form, sheetOf(boxes)).map(binding => [
      binding.row,
      binding.section,
      binding.sure,
    ])
  // (All Heaven Declares: Chorus 2's words under CHORUS 1, the next row)
  assert.deepStrictEqual(
    bound([
      box('CHORUS 1', [
        ['caco', 'cado', 'cafo', 'cago'],
        ['caco', 'cado', 'dafo', 'dago'],
      ]),
    ]),
    [
      [0, 'chorus-1', true],
      [1, 'chorus-2', true],
    ]
  )
  // (All Glory Be To Christ: a verse's two halves, a row each over its music sung twice)
  assert.deepStrictEqual(
    bound([
      box('VERSE 1', [
        ['baco', 'bado', 'bafo', 'bago'],
        ['baho', 'bajo', 'bako', 'balo'],
      ]),
    ]),
    [
      [0, 'verse-1', true],
      [1, 'verse-1', true],
    ]
  )
  // (Holy Forever: under a full row, a few words for a bar or two)
  assert.deepStrictEqual(
    bound([
      box('VERSE 2', [
        [
          'faco',
          'fado',
          'fafo',
          'fago',
          'faho',
          'fajo',
          'fako',
          'falo',
          'famo',
          'fano',
          'faro',
          'faso',
          'fato',
          'favo',
          'fazo',
          'fapo',
        ],
        ['zuzo', 'zozo', 'zaza'],
      ]),
    ]),
    [
      [0, 'verse-2', true],
      [1, 'verse-2', true],
    ]
  )
})

test('a row of words marked "*", alternatives for words of the rows above it, is part of the box: no section, no question', () => {
  // (How Great Thou Art: four verses under VERSE, and a fifth row of a few words each marked with its footnote's "*")
  const chart = readChart(
    '{comment: Verse 1}\n[G]baco bado bafo bago\n{comment: Verse 2}\n[G]caco cado cafo cago'
  )
  const form = chartForm(chart)
  const bindings = bindSheet(
    chart,
    form,
    sheetOf([
      box('VERSE', [
        ['baco', 'bado', 'bafo', 'bago'],
        ['caco', 'cado', 'cafo', 'cago'],
        ['*zuzo', '', '*zozo', ''],
      ]),
    ])
  )
  assert.deepStrictEqual(
    bindings.map(binding => [binding.row, binding.section, binding.by, binding.sure]),
    [
      [0, 'verse-1', 'name', true],
      [1, 'verse-2', 'name', true],
      [2, 'verse-1', 'alternate', true],
    ]
  )
})

test('a later row under a plain name, where the chart has no other of its kind, is that one again: its second time round', () => {
  // (Saviour Of The World's BRIDGE: two rows, the chart's one Bridge's halves; the second's words are word for word Verse 2's last
  // lines too)
  const chart = readChart(
    '{comment: Verse 1}\n[G]baco bado bafo bago\n{comment: Verse 2}\n[G]daco dado jaco jado jafo jago\n{comment: Bridge}\n[C]caco cado cafo jaco jado jafo jago'
  )
  const form = chartForm(chart)
  const sheet = sheetOf([
    box('BRIDGE', [
      ['caco', 'cado', 'cafo'],
      ['jaco', 'jado', 'jafo', 'jago'],
    ]),
  ])
  assert.deepStrictEqual(
    bindSheet(chart, form, sheet)
      .filter(each => each.by !== 'within')
      .map(each => [each.row, each.section, each.sure]),
    [
      [0, 'bridge', true],
      [1, 'bridge', true],
    ]
  )
})

test('a section the sheet does not box, whose words are in a row of a box, is within it: sure, with the box bound to its own', () => {
  // (Love Came Down's Tag: the last bars of its CHORUS 1)
  const chart = readChart(
    '{comment: Chorus 1}\n[G]caco cado cafo cago\n{comment: Tag}\n[C]taco tado tafo tago'
  )
  const form = chartForm(chart)
  const sheet = sheetOf([
    box('CHORUS 1', [['caco', 'cado', 'cafo', 'cago', 'taco', 'tado', 'tafo', 'tago']]),
  ])
  assert.deepStrictEqual(
    bindSheet(chart, form, sheet).map(each => [each.row, each.section, each.by, each.sure]),
    [
      [0, 'chorus-1', 'name', true],
      [0, 'tag', 'within', true],
    ]
  )
})

test('a box named for a section whose words are all another’s, within it, is that other one', () => {
  // (Love Came Down's BRIDGE 1 is its chart's Interlude 2, a section the sheet does not name; its Bridge is BRIDGE 2)
  // (its words are much like its Tag's too, so they alone cannot say which: the Tag is the end of CHORUS 1)
  const chart = readChart(
    '{comment: Chorus 1}\n[G]caco cado cafo iaco iado iafo iago iako\n{comment: Tag}\n[G]iaco iado iafo iago iako\n{comment: Interlude 2}\n[G]iaco iado iafo iago\n{comment: Bridge}\n[C]baco bado bafo bago bako balo'
  )
  const form = chartForm(chart)
  const sheet = sheetOf([
    box('CHORUS 1', [['caco', 'cado', 'cafo', 'iaco', 'iado', 'iafo', 'iago', 'iako']]),
    box('BRIDGE 1', [['iaco', 'iado', 'iafo', 'iago']]),
    box('BRIDGE 2', [['baco', 'bado', 'bafo', 'bago', 'bako', 'balo']]),
  ])
  assert.deepStrictEqual(
    bindSheet(chart, form, sheet)
      .filter(each => each.by !== 'within')
      .map(each => [each.box, each.section, each.sure]),
    [
      [0, 'chorus-1', true],
      [1, 'interlude-2', true],
      [2, 'bridge', true],
    ]
  )
})

test('a box numbered past the chart’s last of its kind is that last one', () => {
  // (Love Came Down's CHORUS 3, where its chart has Chorus 1 and 2; God With Us's INSTRUMENTAL 3, its chart's Instrumental 2 again)
  const chart = readChart(
    '{comment: Chorus 1}\n[G]caco cado cafo cago\n{comment: Chorus 2}\n[C]caco cado cafo cago jaco jado'
  )
  const form = chartForm(chart)
  const sheet = sheetOf([box('CHORUS 3', [['caco', 'cado', 'cafo', 'cago', 'jaco']])])
  assert.deepStrictEqual(
    bindSheet(chart, form, sheet)
      .filter(each => each.by !== 'within')
      .map(each => [each.section, each.sure]),
    [['chorus-2', true]]
  )
})

test('a row with words in a box’s last bar only is the pickup into the next box’s rows: part of the box', () => {
  // (Way Maker's first CHORUS: one row, and under its last bar "You are here" twice, into VERSE 2 & 3's two rows)
  const chart = readChart(
    '{comment: Chorus}\n[G]caco cado cafo cago cako calo\n{comment: Verse 2}\n[C]daco dado dafo dago\n{comment: Verse 3}\n[D]faco fado fafo fago'
  )
  const form = chartForm(chart)
  const pickup = bar(['yo', 'ar', 'he'].map(word => note('C', 4, { syllables: [word, word] })))
  const sheet = sheetOf([
    [...box('CHORUS', [['caco', 'cado', 'cafo', 'cago', 'cako', 'calo']]), pickup],
    box('VERSE 2 & 3', [
      ['daco', 'dado', 'dafo', 'dago'],
      ['faco', 'fado', 'fafo', 'fago'],
    ]),
  ])
  const bindings = bindSheet(chart, form, sheet).map(each => [
    each.box,
    each.row,
    each.section,
    each.by,
    each.sure,
  ])
  assert.deepStrictEqual(bindings, [
    [0, 0, 'chorus', 'name', true],
    [0, 1, 'chorus', 'pickup', true],
    [1, 0, 'verse-2', 'name', true],
    [1, 1, 'verse-3', 'name', true],
  ])
})

test('a box named for more sections than it has rows of words is each of them a time it is played: Majesty’s CHORUS 1 & 2', () => {
  // (Chorus 1 is its first half; a repeat half way through takes the sheet back to the verse, and the second time it is played
  // through, Chorus 2)
  const chart = readChart(
    '{comment: Verse 1}\n[G]baco bado bafo bago\n{comment: Chorus 1}\n[C]caco cado cafo\n{comment: Verse 2}\n[G]daco dado dafo dago\n{comment: Chorus 2}\n[C]caco cado cafo jaco jado jafo'
  )
  const form = chartForm(chart)
  const sung = (...words: string[]) => words.map(word => note('C', 4, { syllables: [word] }))
  const verse = [
    bar(sung('baco', 'bado'), { section: 'VERSE', repeatStart: true }),
    bar(sung('bafo', 'bago')),
  ].map((measure, i) => ({
    ...measure,
    voices: [
      measure.voices[0]?.map(e =>
        e.kind === 'note'
          ? {
              ...e,
              syllables: [e.syllables[0] ?? '', ['daco', 'dado', 'dafo', 'dago'][i * 2] ?? ''],
            }
          : e
      ) ?? [],
    ],
  }))
  const chorus = [
    bar(sung('caco', 'cado', 'cafo'), { section: 'CHORUS 1 & 2', barline: 'repeat-end' }),
    bar(sung('jaco', 'jado', 'jafo')),
  ]
  const bindings = bindSheet(chart, form, sheetOf([verse, chorus]))
  assert.deepStrictEqual(
    bindings
      .filter(binding => binding.box === 1)
      .map(binding => [binding.row, binding.section, binding.sure]),
    [
      [0, 'chorus-1', true],
      [1, 'chorus-2', true],
    ]
  )
})

test('a box named for more sections than its rows, which the chart has as one, is that one: You Are Holy’s CHORUS 1 & 2 (sung together)', () => {
  // (two counter-melodies sung at once, not one each time through: the chart's one section is both)
  const chart = readChart(
    '{comment: Verse}\n[G]baco bado bafo bago\n{comment: Chorus 1 and 2 (sung together)}\n[C]caco cado cafo jaco jado jafo'
  )
  const form = chartForm(chart)
  const sung = (...words: string[]) => words.map(word => note('C', 4, { syllables: [word] }))
  const verse = [
    bar(sung('baco', 'bado'), { section: 'VERSE', repeatStart: true }),
    bar(sung('bafo', 'bago')),
  ]
  const chorus = [
    bar(sung('caco', 'cado', 'cafo'), { section: 'CHORUS 1 & 2 (sung together)' }),
    bar(sung('jaco', 'jado', 'jafo'), { barline: 'repeat-end' }),
  ]
  const bindings = bindSheet(chart, form, sheetOf([verse, chorus]))
  const [section] = form.sections.filter(each => each.kind === 'chorus')
  assert.deepStrictEqual(
    bindings
      .filter(binding => binding.box === 1)
      .map(binding => [binding.row, binding.section, binding.sure]),
    [[0, section?.id, true]]
  )
})

test('a CODA, a coda the sheet does not box, is bound by its words: Our God He Reigns’s is its Ending', () => {
  const chart = readChart(
    '{comment: Verse 1}\n[G]baco bado bafo bago\n{comment: Ending}\n[C]caco cado cafo cago'
  )
  const bindings = bindSheet(
    chart,
    chartForm(chart),
    sheetOf([
      box('VERSE 1', [['baco', 'bado', 'bafo', 'bago']]),
      // (its words all in its last bar, as Our God He Reigns's are, after bars of the D.S.'s music)
      [
        bar([note('C')], { section: 'CODA' }),
        bar([note('C')]),
        bar(['caco', 'cado', 'cafo', 'cago'].map(word => note('C', 4, { syllables: [word] }))),
      ],
    ])
  )
  assert.deepStrictEqual(
    bindings.map(binding => [binding.section, binding.by, binding.sure]),
    [
      ['verse-1', 'name', true],
      ['ending', 'words', true],
    ]
  )
})

test('a box the play order never comes to is bound by its name, weighed against all its bars', () => {
  // (a 2nd ending with no 1st and no repeat: never played)
  const chart = readChart(
    '{comment: Verse 1}\n[G]baco bado bafo bago\n{comment: Chorus}\n[C]caco cado cafo cago'
  )
  const form = chartForm(chart)
  const chorus = box('CHORUS', [['caco', 'cado', 'cafo', 'cago']]).map(measure => ({
    ...measure,
    ending: { label: '2', start: true, stop: true, closed: false },
  }))
  const bindings = bindSheet(
    chart,
    form,
    sheetOf([box('VERSE 1', [['baco', 'bado', 'bafo', 'bago']]), chorus])
  )
  assert.deepStrictEqual(
    bindings.map(binding => [binding.section, binding.sure]),
    [
      ['verse-1', true],
      ['chorus', true],
    ]
  )
})

test('a box name is read as a label, with ranges and lists of numbers', () => {
  const numbers = (name: string) => boxLabel(name).parts.map(part => `${part.kind} ${part.number}`)
  assert.deepStrictEqual(numbers('VERSE 1 - 3'), ['verse 1', 'verse 2', 'verse 3'])
  assert.deepStrictEqual(numbers('VERSE 1, 2 & 3'), ['verse 1', 'verse 2', 'verse 3'])
  assert.deepStrictEqual(numbers('CHORUS 1 & 2'), ['chorus 1', 'chorus 2'])
  assert.deepStrictEqual(numbers('Chorus 1  -  4/4'), ['chorus 1'])
  // (a range too long to be verses is left as written)
  assert.deepStrictEqual(numbers('VERSE 1 - 40'), ['verse 1'])
})

/** A chart made from a sheet: its sections' labels, each with the part it says it is */
const madeOf = (...sections: [label: string, part: string | null][]) => {
  const chart = readChart(
    sections
      .map(([label, part], i) =>
        [
          `{comment: ${label}}`,
          ...(part ? [`{x_chordless_part: ${part}}`] : []),
          `[G]${LETTERS[i]}ab ${LETTERS[i]}ob ${LETTERS[i]}ub`,
        ].join('\n')
      )
      .join('\n\n')
  )
  return { chart, form: chartForm(chart) }
}
/** Bars 1 and 2 with no name over them, then a box at bar 3 and one at bar 5 */
const BOXES = melodyOf('Song', [
  bar([note('C')], { number: 1 }),
  bar([note('C')], { number: 2 }),
  bar([note('C')], { number: 3, section: 'VERSE' }),
  bar([note('C')], { number: 4 }),
  bar([note('C')], { number: 5, section: 'CHORUS' }),
])
const madeBindings = (...sections: [label: string, part: string | null][]) => {
  const { chart, form } = madeOf(...sections)
  const labels = new Map(form.sections.map(section => [section.id, section]))
  return (
    bindMade(chart, form, BOXES)?.map(({ box, row, section, variant, by, sure }) => [
      box,
      row,
      labels.get(section as string)?.variants[variant as number]?.label,
      by,
      sure,
    ]) ?? null
  )
}

test('a chart made from the sheet is bound by the part each section says it is, whatever it is called', () => {
  assert.deepEqual(
    madeBindings(['INTRO', '1/1'], ['Bridge', '3/1'], ['Tag', '3/2'], ['Verse', '5/1']),
    [
      [0, 0, 'INTRO', 'made', true],
      [1, 0, 'Bridge', 'made', true],
      [1, 1, 'Tag', 'made', true],
      [2, 0, 'Verse', 'made', true],
    ]
  )
})

test('a made chart’s section that a person added is bound to nothing, one they copied once, and one they took out not at all', () => {
  assert.deepEqual(
    madeBindings(['INTRO', '1/1'], ['Verse 1', '3/1'], ['Mine', null], ['Verse 9', '3/1']),
    [
      [0, 0, 'INTRO', 'made', true],
      [1, 0, 'Verse 1', 'made', true],
    ]
  )
})

test('the first words before a made chart’s first section are a lead-in to it', () => {
  assert.deepEqual(madeBindings(['Verse', '3/1'], ['Chorus', '5/1']), [
    [0, 0, 'Verse', 'lead-in', true],
    [1, 0, 'Verse', 'made', true],
    [2, 0, 'Chorus', 'made', true],
  ])
})

test('a chart that says no parts, or one of a sheet whose boxes are elsewhere, is not bound as made', () => {
  assert.equal(madeBindings(['Verse', null], ['Chorus', null]), null)
  assert.equal(madeBindings(['Verse', '3/1'], ['Chorus', '4/1']), null)
  assert.equal(madeBindings(['Verse', '99/1']), null)
})
