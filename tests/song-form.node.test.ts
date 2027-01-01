/**
 * A song's form from its chart (src/js/chart/song-form.ts, `docs/RECONCILE.md`). Over generated charts (see "Property tests" in
 * docs/TESTING.md): sections of every kind, numbered or not, lettered variants, `~~` continuations, with words or only bars. The
 * form holds each written section once, as a variant of the one section its kind and number make; the guessed order keeps the
 * written order and only adds choruses (and their pre-choruses), or in a song with no chorus an instrumental between its verses,
 * where the rules say; a variant is told from its first by its words and chords. Then the rules, as examples from the library's charts.
 *
 * Seeded, so every run is the same. To look further:
 *   CHORDLESS_FUZZ_RUNS=20000 CHORDLESS_FUZZ_SEED=$RANDOM just test-node tests/song-form.node.test.ts
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as fc from 'fast-check'
import { readChart } from '../src/js/chart/chart-read.ts'
import { chartForm, relationOf, variantWords } from '../src/js/chart/song-form.ts'

const params = {
  numRuns: Number(process.env.CHORDLESS_FUZZ_RUNS ?? 500),
  seed: Number(process.env.CHORDLESS_FUZZ_SEED ?? 20261220),
}

const NAMES = {
  verse: 'Verse',
  'pre-chorus': 'Pre-Chorus',
  chorus: 'Chorus',
  bridge: 'Bridge',
  intro: 'Intro',
  instrumental: 'Instrumental',
  interlude: 'Interlude',
  turnaround: 'Turnaround',
  ending: 'Ending',
  tag: 'Tag',
} as const
type Kind = keyof typeof NAMES
/** What is played between the verses of a song with no chorus */
const BETWEEN: string[] = ['instrumental', 'interlude', 'turnaround'] satisfies Kind[]

const WORDS = ['grace', 'love', 'king', 'holy', 'light', 'free', 'name', 'sing', 'rise', 'word']
const CHORDS = ['G', 'C', 'D', 'Em', 'Am7', 'Bm', 'D/F#']

/** A section as written: its label, and a line or two of words and chords, or of bars */
const sectionArb = fc.record({
  kind: fc.constantFrom(...(Object.keys(NAMES) as Kind[])),
  number: fc.option(fc.integer({ min: 1, max: 3 }), { nil: null }),
  letter: fc.option(fc.constantFrom('a', 'b'), { nil: null }),
  continues: fc.boolean(),
  words: fc.boolean(),
  lines: fc.array(
    fc.tuple(
      fc.constantFrom(...CHORDS),
      fc.array(fc.constantFrom(...WORDS), { minLength: 1, maxLength: 4 })
    ),
    {
      minLength: 1,
      maxLength: 2,
    }
  ),
})
type Section = typeof sectionArb extends fc.Arbitrary<infer T> ? T : never

const label = (section: Section) =>
  `${NAMES[section.kind]}${section.number !== null ? ` ${section.number}${section.letter ?? ''}` : ''}`
const body = (section: Section) =>
  section.lines.map(([chord, words]) =>
    section.words ? `[${chord}]${words.join(' ')}` : `[|] [${chord}] [|]`
  )

function write(sections: Section[]): string {
  const out = ['{title: Song}', '{key: G}']
  sections.forEach((section, i) => {
    out.push(`{comment: ${label(section)}}`, ...body(section))
    // (a `~~` goes on with the section before: never the first)
    if (section.continues && i > 0) out.push('{comment: ~~}', ...body(section))
  })
  return `${out.join('\n')}\n`
}

const chartArb = fc.array(sectionArb, { maxLength: 10 })
const idOf = (section: Section) =>
  `${section.kind}${section.number === null ? '' : `-${section.number}`}`

test('the form holds each written section once, as a variant of the section its kind and number make', async () => {
  await fc.assert(
    fc.property(chartArb, sections => {
      const chart = readChart(write(sections))
      const form = chartForm(chart)
      // (in the order they are first written, each once)
      const firsts = [...new Set(sections.map(idOf))]
      assert.deepStrictEqual(
        form.sections.map(section => section.id),
        firsts
      )
      // (the written order is the chart's, each step the next variant of its section)
      assert.deepStrictEqual(
        form.written.map(step => step.section),
        sections.map(idOf)
      )
      const seen = new Map<string, number>()
      form.written.forEach(step => {
        const n = seen.get(step.section) ?? 0
        assert.equal(step.variant, n)
        assert.equal(step.written, true)
        seen.set(step.section, n + 1)
      })
      // (every section of the chart is in one variant, a `~~` with the one it goes on from)
      const held = form.sections.flatMap(section =>
        section.variants.flatMap(variant => variant.sections)
      )
      assert.deepStrictEqual(
        [...held].sort((a, b) => a - b),
        chart.sections.map((_, i) => i)
      )
      for (const section of form.sections) {
        assert.equal(section.variants[0]?.relation, 'first')
        for (const variant of section.variants) {
          const [head, ...rest] = variant.sections.map(i => chart.sections[i])
          assert.equal(head?.label?.continues, false)
          assert.ok(rest.every(each => each?.label?.continues))
        }
        assert.equal(
          section.words,
          sections.some(each => idOf(each) === section.id && each.words)
        )
      }
    }),
    params
  )
})

test('the guess keeps the written order, and only adds a section that is written somewhere: a chorus or a pre-chorus before one, or with no chorus an instrumental', async () => {
  await fc.assert(
    fc.property(chartArb, sections => {
      const form = chartForm(readChart(write(sections)))
      assert.deepStrictEqual(
        form.guess.filter(step => step.written),
        form.written
      )
      const kind = (id: string) => form.sections.find(section => section.id === id)?.kind
      const hasChorus = form.sections.some(section => section.kind === 'chorus')
      const canAdd = hasChorus ? ['chorus', 'pre-chorus'] : BETWEEN
      form.guess.forEach((step, i) => {
        if (step.written) return
        assert.ok(canAdd.includes(kind(step.section) ?? ''), step.section)
        assert.ok(
          form.written.some(each => each.section === step.section && each.variant === step.variant)
        )
        // (an added pre-chorus leads into an added chorus)
        if (kind(step.section) === 'pre-chorus') {
          const next = form.guess[i + 1]
          assert.ok(next && !next.written && kind(next.section) === 'chorus')
        }
      })
    }),
    params
  )
})

test('in the guess of a song with no chorus, an instrumental it has is between every two verses, and nothing else is added', async () => {
  await fc.assert(
    fc.property(chartArb, all => {
      const sections = all.filter(section => section.kind !== 'chorus')
      const form = chartForm(readChart(write(sections)))
      const kind = (step: { section: string } | undefined) =>
        form.sections.find(section => section.id === step?.section)?.kind ?? ''
      const has = form.sections.some(section => BETWEEN.includes(section.kind))
      form.guess.forEach((step, i) => {
        const [before, after] = [form.guess[i - 1], form.guess[i + 1]]
        // (no verse is straight after another, unless the song has nothing to play between them)
        if (kind(step) === 'verse' && kind(after) === 'verse') assert.equal(has, false)
        // (one is added only between two verses: never at the end, nor beside one that is written)
        if (!step.written) assert.deepStrictEqual([kind(before), kind(after)], ['verse', 'verse'])
      })
    }),
    params
  )
})

test('in the guess, each run of verses leads to a chorus or a pre-chorus, and a chorus comes after the last bridge', async () => {
  await fc.assert(
    fc.property(chartArb, sections => {
      const form = chartForm(readChart(write(sections)))
      if (!form.sections.some(section => section.kind === 'chorus')) return
      const kinds = form.guess.map(
        step => form.sections.find(section => section.id === step.section)?.kind
      )
      kinds.forEach((kind, i) => {
        if (kind !== 'verse' || kinds[i + 1] === 'verse') return
        const after = kinds.slice(i + 1)
        const end = after.findIndex(each => each === 'verse' || each === 'bridge')
        const until = end < 0 ? after : after.slice(0, end)
        assert.ok(until.includes('chorus') || until.includes('pre-chorus'), kinds.join(' '))
      })
      const lastBridge = kinds.lastIndexOf('bridge')
      if (lastBridge >= 0) assert.ok(kinds.slice(lastBridge).includes('chorus'), kinds.join(' '))
    }),
    params
  )
})

test('verses written together are sung together, and nothing is added between verses or bridges where a chorus is written', async () => {
  await fc.assert(
    fc.property(chartArb, sections => {
      const form = chartForm(readChart(write(sections)))
      const kind = (step: { section: string } | undefined) =>
        form.sections.find(section => section.id === step?.section)?.kind
      // (a verse written straight after a verse is sung straight after it, in a song with a chorus)
      const hasChorus = form.sections.some(section => section.kind === 'chorus')
      form.written.forEach((step, i) => {
        if (!hasChorus) return
        const next = form.written[i + 1]
        if (kind(step) !== 'verse' || kind(next) !== 'verse') return
        assert.equal(form.guess[form.guess.indexOf(step) + 1], next)
      })
      // (between one verse or bridge and the next, a chorus is added only where none is written)
      let stretch: typeof form.guess = []
      for (const step of [...form.guess, null]) {
        if (step === null || kind(step) === 'verse' || kind(step) === 'bridge') {
          if (stretch.some(each => !each.written))
            assert.ok(
              !stretch.some(each => each.written && kind(each) === 'chorus'),
              JSON.stringify(stretch)
            )
          stretch = []
        } else stretch.push(step)
      }
    }),
    params
  )
})

const linesArb = fc.array(
  fc.tuple(
    fc.constantFrom(...CHORDS),
    fc.array(fc.constantFrom(...WORDS), { minLength: 3, maxLength: 6 })
  ),
  { minLength: 1, maxLength: 3 }
)
const sectionOf = (lines: [string, string[]][]) =>
  readChart(
    `{comment: Chorus}\n${lines.map(([chord, words]) => `[${chord}]${words.join(' ')}`).join('\n')}\n`
  ).sections

test('a variant is the same as its first, has other chords, or other words, as its words and chords say', async () => {
  await fc.assert(
    fc.property(linesArb, linesArb, (lines, other) => {
      const first = sectionOf(lines)
      assert.equal(relationOf(first, first), 'same')
      // (the same words over other chords)
      const moved = lines.map(([chord, words]): [string, string[]] => [
        chord === 'G' ? 'A' : 'G',
        words,
      ])
      assert.equal(relationOf(first, sectionOf(moved)), 'other-chords')
      // (words no line of the first has)
      const strange = other.map(([chord, words]): [string, string[]] => [
        chord,
        words.map(word => `${word}zz`),
      ])
      assert.equal(relationOf(first, sectionOf(strange)), 'other-words')
    }),
    params
  )
})

/** The guessed order of a chart of these labels, by label */
function guessed(...labels: string[]): string[] {
  const chart = readChart(labels.map(each => `{comment: ${each}}\n[G]words of ${each}`).join('\n'))
  const form = chartForm(chart)
  return form.guess.map(step => {
    const section = form.sections.find(each => each.id === step.section)
    return section?.variants[step.variant]?.label ?? '?'
  })
}

test('the rules of the guess, as the library writes its charts', () => {
  // (each verse, then the chorus; a chorus after the bridge)
  assert.deepStrictEqual(guessed('Verse 1', 'Chorus', 'Verse 2', 'Bridge'), [
    'Verse 1',
    'Chorus',
    'Verse 2',
    'Chorus',
    'Bridge',
    'Chorus',
  ])
  // (verses written together are sung together: two to a chorus)
  assert.deepStrictEqual(guessed('Verse 1', 'Verse 2', 'Chorus', 'Verse 3', 'Verse 4'), [
    'Verse 1',
    'Verse 2',
    'Chorus',
    'Verse 3',
    'Verse 4',
    'Chorus',
  ])
  // (Way Maker: the last two verses together, the chorus before the tag)
  assert.deepStrictEqual(
    guessed(
      'Verse 1',
      'Chorus',
      'Verse 2',
      'Verse 3',
      'Tag 1a',
      'Bridge',
      'Instrumental',
      'Tag 1b'
    ),
    [
      'Verse 1',
      'Chorus',
      'Verse 2',
      'Verse 3',
      'Chorus',
      'Tag 1a',
      'Bridge',
      'Instrumental',
      'Chorus',
      'Tag 1b',
    ]
  )
  // (the pre-chorus comes back with the chorus)
  assert.deepStrictEqual(guessed('Verse 1', 'Pre-Chorus', 'Chorus', 'Verse 2', 'Ending'), [
    'Verse 1',
    'Pre-Chorus',
    'Chorus',
    'Verse 2',
    'Pre-Chorus',
    'Chorus',
    'Ending',
  ])
  // (a pre-chorus written after a verse is the chart saying what follows it: The Stand)
  assert.deepStrictEqual(
    guessed('Verse 1', 'Pre-Chorus 1a', 'Verse 2', 'Pre-Chorus 1b', 'Chorus'),
    ['Verse 1', 'Pre-Chorus 1a', 'Verse 2', 'Pre-Chorus 1b', 'Chorus']
  )
  // (the latest chorus written before a verse is the one sung after it)
  assert.deepStrictEqual(guessed('Verse 1', 'Chorus 1a', 'Verse 2', 'Chorus 1b', 'Verse 3'), [
    'Verse 1',
    'Chorus 1a',
    'Verse 2',
    'Chorus 1b',
    'Verse 3',
    'Chorus 1b',
  ])
  // (a chart that opens on the chorus)
  assert.deepStrictEqual(guessed('Chorus 1a', 'Verse 1', 'Chorus 1b', 'Verse 2'), [
    'Chorus 1a',
    'Verse 1',
    'Chorus 1b',
    'Verse 2',
    'Chorus 1b',
  ])
})

test('the rules of the guess for a song with no chorus, a hymn mostly', () => {
  // (its instrumental between each verse and the next, and not after the last: Be Thou My Vision)
  assert.deepStrictEqual(guessed('Verse 1', 'Instrumental', 'Verse 2', 'Verse 3', 'Ending'), [
    'Verse 1',
    'Instrumental',
    'Verse 2',
    'Instrumental',
    'Verse 3',
    'Ending',
  ])
  // (written after them all)
  assert.deepStrictEqual(guessed('Intro', 'Verse 1', 'Verse 2', 'Interlude'), [
    'Intro',
    'Verse 1',
    'Interlude',
    'Verse 2',
    'Interlude',
  ])
  // (nothing to play between them, an intro being only for the start; and a song with a chorus is not played this way)
  assert.deepStrictEqual(guessed('Intro', 'Verse 1', 'Verse 2'), ['Intro', 'Verse 1', 'Verse 2'])
  assert.deepStrictEqual(guessed('Verse 1', 'Verse 2', 'Chorus', 'Instrumental'), [
    'Verse 1',
    'Verse 2',
    'Chorus',
    'Instrumental',
  ])
})

test('a label that names no section is no label: an empty one, or a `~~` with nothing before it', () => {
  for (const text of ['{comment: ~~}\n[G]a\n', '{comment: }\n[G]a\n']) {
    const form = chartForm(readChart(text))
    assert.deepStrictEqual(
      form.sections.map(section => [section.id, section.name]),
      [['untitled', '']]
    )
  }
})

test('a form section is named and numbered as the chart first writes it, and a label of no known kind by its name', () => {
  const form = chartForm(
    readChart(
      '[G]before\n{comment: Chorus 1a}\n[G]a\n{comment: Yoruba}\n[G]b\n{comment: ~~}\n[G]c\n'
    )
  )
  assert.deepStrictEqual(
    form.sections.map(section => [
      section.id,
      section.name,
      section.variants.map(variant => variant.sections),
    ]),
    [
      ['untitled', '', [[0]]],
      ['chorus-1', 'Chorus 1', [[1]]],
      ['other-yoruba', 'Yoruba', [[2, 3]]],
    ]
  )
})

test('a chart’s words are read whole where a chord sits in a word, or SongSelect writes it split with a hyphen', () => {
  const chart = readChart(
    '{comment: Verse}\n[E]Je   [G#m7]-   [A]sus, ho[B]ly a - [A]nointed one\n'
  )
  const form = chartForm(chart)
  const variant = form.sections[0]?.variants[0]
  assert.ok(variant)
  assert.deepEqual(variantWords(chart, variant), ['jesus', 'holy', 'anointed', 'one'])
})

test('a section whose words are a singer’s own, shown as its chords, has none that are sung', () => {
  const form = chartForm(
    readChart(
      '{comment: Verse}\n[G]Holy\n{comment: Instrumental}\n{x_chordless_chords_only: yes}\n[C]Oh yeah\n'
    )
  )
  assert.deepStrictEqual(
    form.sections.map(section => [section.name, section.words]),
    [
      ['Verse', true],
      ['Instrumental', false],
    ]
  )
})
