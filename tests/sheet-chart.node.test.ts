import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { readChart, toParsedChart } from '../src/js/chart/chart-read.ts'
import { ChordProParser } from '../src/js/chart/parser.ts'
import { sheetChart } from '../src/js/chart/sheet-chart.ts'
import type { ScoreDirection, ScoreMeasure } from '../src/js/score/score.ts'
import { type MeasureOptions, measure, melodyOf } from './score-build.ts'

/** A bar of four quarter notes, sung to `words` (a string of four syllables), and to a row of its own for each of `more` */
function bar(number: number, words: string, options: MeasureOptions = {}, ...more: string[]) {
  const syllables = words.split(' ')
  const made = measure(
    number,
    [0, 1, 2, 3].map(i => `C4:1:${syllables[i] ?? ''}`),
    options
  )
  return withRows(made, ...more)
}

/** The bar with more rows of words under its notes (`_`: none under that note) */
function withRows(made: ScoreMeasure, ...more: string[]): ScoreMeasure {
  for (const [at, row] of more.entries())
    row.split(' ').forEach((syllable, i) => {
      const event = made.voices[0]?.[i]
      if (event?.kind === 'note') event.syllables[at + 1] = syllable === '_' ? '' : syllable
    })
  return made
}

const chartOf = (measures: ScoreMeasure[], chordpro: string | null = null, key = 'C') =>
  sheetChart(melodyOf(null, measures), chordpro, { key })

const names = (text: string) => [...text.matchAll(/\{comment: ([^}]*)\}/g)].map(match => match[1])

const ending = (label: string) => ({ label, start: true, stop: true, closed: true })

describe('sheetChart', () => {
  /** A chorus sung to `pickup` the first time, whose 1st ending goes back to it with `back` */
  const goesBack = (pickup: string, back: string, ...rows: string[]) => [
    bar(1, 'Grace is all mine', { section: 'VERSE' }),
    measure(2, ['r:2', ...pickup.split(' ').map(word => `C4:1:${word}`)]),
    bar(3, 'stand in awe now', { section: 'CHORUS', repeatStart: true }, ...rows),
    measure(4, ['C4:1:Lord.', 'r:1', ...back.split(' ').map(word => `C4:1:${word}`)], {
      ending: ending('1'),
      barline: 'repeat-end',
      chords: [
        [0, 'C'],
        [2, 'G'],
      ],
    }),
    measure(5, ['C4:4:Lord.'], { ending: ending('2') }),
    bar(6, 'All is well now', { section: 'ENDING' }),
  ]
  const chorusOf = (text: string) => text.slice(text.indexOf('{comment: CHORUS')).split('\n\n')[0]

  it('does not end a section with the last of its pickup, which leads back into it, and keeps the chord', () => {
    const chart =
      '{comment: Verse}\nGrace is all mine\n\n{comment: Chorus}\nAnd I stand in awe now Lord\nI stand in awe now Lord\n\n{comment: Ending}\nAll is well now'
    for (const chordpro of [null, chart]) {
      const chorus = chorusOf(chartOf(goesBack('And I', 'I'), chordpro)) as string
      assert.match(chorus, /And I stand in awe now \[C\]Lord \[G\]$/)
    }
    // (a word on two notes)
    const holy = chorusOf(chartOf(goesBack('Ho- ly', 'Ho- ly'))) as string
    assert.match(holy, /Holy stand in awe now \[C\]Lord \[G\]$/)
  })

  it('keeps words that lead back where the pickup has others, or the box has another row of words', () => {
    assert.match(chorusOf(chartOf(goesBack('And I', 'We'))) as string, /\[G\]We$/)
    // (more words than the pickup has)
    assert.match(chorusOf(chartOf(goesBack('I', 'And I'))) as string, /\[G\]And I$/)
    assert.match(chorusOf(chartOf(goesBack('And I', 'I', 'sing of love now'))) as string, /\[G\]I$/)
  })

  it('writes the sheet’s sections by its own names, with every chord, whatever the song’s ChordPro calls them', () => {
    const sheet = [
      bar(1, 'Holy is the Lord', {
        section: 'VERSE',
        chords: [
          [0, 'C'],
          [1, 'Am'],
          [3, 'G'],
        ],
      }),
      bar(2, 'Sing to Him now', { section: 'CHORUS', chords: [[0, 'F']] }),
    ]
    const wanted = [
      '{comment: VERSE}\n{x_chordless_part: 1/1}\n[C]Holy [Am]is the [G]Lord\n',
      '{comment: CHORUS}\n{x_chordless_part: 2/1}\n[F]Sing to Him now\n',
    ].join('\n')
    assert.equal(chartOf(sheet), wanted)
    const chart =
      '{comment: Verse 1}\n[C]Holy is the Lord\n\n{comment: Chorus 1a}\n[F]Sing to Him now'
    assert.equal(chartOf(sheet, chart), wanted)
  })

  it('has no marks at the end of a line, and keeps those within it, a quotation’s end, a bracket and an apostrophe', () => {
    /** The words of a line that ends in this, with a chord at its start */
    const line = (words: string, chordpro: string | null = null) =>
      chartOf([bar(1, words, { section: 'VERSE', chords: [[0, 'C']] })], chordpro).split('\n')[2]
    for (const mark of ['.', ',', ';', ':', '!', '?', '…', '...', '–', '—', '?!'])
      assert.equal(line(`Red, blue; and green${mark}`), '[C]Red, blue, and green')
    assert.equal(line('“Red and blue green.”'), '[C]“Red and blue green”')
    assert.equal(line('(Red and blue green),'), '[C](Red and blue green)')
    assert.equal(line('Red and blue singin’.'), '[C]Red and blue singin’')
    // (and with the song's ChordPro to lay it out)
    const chart = '{comment: Verse}\nRed and\nBlue green'
    assert.equal(line('Red and, blue green.', chart), '[C]Red and')
  })

  it('has a comma for a full stop or a semicolon within a line, and leaves other marks', () => {
    const line = (words: string) =>
      chartOf([bar(1, words, { section: 'VERSE', chords: [[0, 'C']] })]).split('\n')[2]
    assert.equal(line('Red. blue; and green'), '[C]Red, blue, and green')
    assert.equal(line('“Red.” blue; and green'), '[C]“Red,” blue, and green')
    // (a bracket needs neither)
    assert.equal(line('(Red.) blue and green'), '[C](Red) blue and green')
    assert.equal(line('Red... blue! and green'), '[C]Red... blue! and green')
  })

  it('has no mark before the chords played after a line’s last word, which stay where they are', () => {
    const sheet = [
      bar(1, 'Red and blue green.', { section: 'VERSE', chords: [[0, 'C']] }),
      bar(2, '', {
        chords: [
          [0, 'F'],
          [2, 'G'],
        ],
      }),
    ]
    const [, , line] = chartOf(sheet, '{comment: Verse}\nRed and blue green').split('\n')
    assert.equal(line, '[C]Red and blue green [F] [G]')
  })

  it('names the sections of a sheet that names none by the ChordPro’s, where its words are', () => {
    const sheet = [
      bar(1, 'Holy is the Lord', { chords: [[0, 'C']] }),
      bar(2, 'Sing to Him now', { chords: [[0, 'F']] }),
    ]
    const chart = '{comment: Verse 1}\nHoly is the Lord\n\n{comment: Chorus}\nSing to Him now'
    assert.equal(
      chartOf(sheet, chart),
      [
        '{comment: Verse 1}\n{x_chordless_part: 1/1}\n[C]Holy is the Lord\n',
        '{comment: Chorus}\n{x_chordless_part: 2/1}\n[F]Sing to Him now\n',
      ].join('\n')
    )
    assert.deepEqual(names(chartOf(sheet)), ['VERSE'])
  })

  it('names a box with no words and no name for its place: an intro where it is first, and only a section elsewhere', () => {
    const played = (number: number, chord: string, options: object = {}) =>
      bar(number, '', { chords: [[0, chord]], ...options })
    const sheet = [
      played(1, 'C'),
      bar(2, 'Holy is the Lord', { section: 'CHORUS', chords: [[0, 'F']] }),
      // (a tempo that an older reading has as a box)
      played(3, 'G', { section: '= 74' }),
    ]
    assert.deepEqual(names(chartOf(sheet)), ['INTRO', 'CHORUS', 'Section'])
  })

  it('writes a section for each row of words under a box, named for its row', () => {
    const box = (section: string) => [bar(1, 'one two three four', { section }, 'five six sev en')]
    assert.deepEqual(names(chartOf(box('VERSE 2 & 3'))), ['VERSE 2', 'VERSE 3'])
    assert.deepEqual(names(chartOf(box('VERSE'))), ['VERSE 1', 'VERSE 2'])
    assert.deepEqual(names(chartOf(box('VERSE 2'))), ['VERSE 2 (1)', 'VERSE 2 (2)'])
  })

  it('leaves out a row that is no section: other words for a row above, a pickup, and one with words only before the box', () => {
    const next = bar(3, 'Sing to Him now', { section: 'CHORUS' })
    const verse = (last: string, ...rows: string[]) => [
      bar(1, 'Holy is the Lord', { section: 'VERSE' }, ...rows),
      bar(2, 'God of all time', {}, last),
      next,
    ]
    assert.deepEqual(names(chartOf(verse('_ _ _ _', '*Mighty is the King'))), ['VERSE', 'CHORUS'])
    assert.deepEqual(names(chartOf(verse('_ _ _ And'))), ['VERSE', 'CHORUS'])
    assert.deepEqual(names(chartOf(verse('Lord of all days', 'Mighty is the King'))), [
      'VERSE 1',
      'CHORUS',
      'VERSE 2',
    ])
    // (each verse has its own word into the chorus)
    const into = withRows(measure(2, ['C4:2:time', 'r:1', 'C4:1:And']), 'days _ Now')
    const [first] = verse('_ _ _ _', 'Mighty is the King') as [ScoreMeasure, ...ScoreMeasure[]]
    assert.deepEqual(names(chartOf([first, into, next])), ['VERSE 1', 'CHORUS', 'VERSE 2'])
  })

  it('writes a box named for two sections, with one row of words, as each, where they do not sing the same', () => {
    const box = (first: string, second: string) => [
      bar(1, 'Sing to Him now', { section: 'CHORUS 1 & 2', repeatStart: true }),
      bar(2, first, { ending: ending('1'), barline: 'repeat-end' }),
      bar(3, second, { ending: ending('2') }),
    ]
    assert.deepEqual(names(chartOf(box('for all our days', 'for all our days'))), ['CHORUS 1 & 2'])
    const text = chartOf(box('for all our days', 'till He comes back'))
    assert.deepEqual(names(text), ['CHORUS 1', 'CHORUS 2'])
    assert.match(text, /CHORUS 1\}\n\{x_chordless_part: 1\/1\}\nSing to Him now for all our days\n/)
    assert.match(
      text,
      /CHORUS 2\}\n\{x_chordless_part: 1\/2\}\nSing to Him now till He comes back\n/
    )
  })

  it('says which part of the sheet each section was made from: the bar its box starts at, and its row of words', () => {
    const text = chartOf([
      bar(1, 'Holy is the Lord', { section: 'VERSE' }, 'Mighty is the King'),
      bar(2, 'God of all time', {}, 'Lord of all days'),
      bar(3, 'Sing to Him now', { section: 'CHORUS' }),
    ])
    const parts = readChart(text).sections.map(section => section.part)
    assert.deepEqual(parts, [
      { bar: 1, row: 1 },
      { bar: 3, row: 1 },
      { bar: 1, row: 2 },
    ])
  })

  it('puts the words before the first box in the section they lead into', () => {
    const first = bar(1, '_ _ _ And')
    const [note] = first.voices as [ScoreMeasure['voices'][number]]
    for (const event of note)
      if (event.kind === 'note' && event.syllables[0] === '_') event.syllables[0] = ''
    const text = chartOf([first, bar(2, 'Holy is the Lord', { section: 'VERSE' })])
    assert.deepEqual(names(text), ['VERSE'])
    assert.match(text, /And\s+Holy is the Lord/)
  })

  it('names a box with no name: an intro, by the ChordPro’s section of its words, or as a section', () => {
    const chords = measure(1, ['r:4'], {
      chords: [
        [0, 'C'],
        [2, 'F'],
      ],
    })
    const verse = bar(2, 'Holy is the Lord', { section: 'VERSE' })
    assert.deepEqual(names(chartOf([chords, verse])), ['INTRO', 'VERSE'])
    const hymn = [
      bar(1, 'Holy is the Lord'),
      bar(2, 'God of all time'),
      bar(3, 'now and ever more'),
    ]
    assert.deepEqual(names(chartOf(hymn)), ['VERSE'])
    const chart = '{comment: Verse 1}\nHoly is the Lord\nGod of all time\nnow and ever more'
    assert.deepEqual(names(chartOf(hymn, chart)), ['Verse 1'])
  })

  it('says where the key changes, once', () => {
    const text = chartOf([
      bar(1, 'Holy is the Lord', { section: 'VERSE 1' }),
      bar(2, 'Sing to Him now', { section: 'VERSE 2', fifths: 2 }),
      bar(3, 'God of all time', { section: 'VERSE 3', fifths: 2 }),
      bar(4, 'now and ever more', { section: 'VERSE 4' }),
    ])
    const at = text.split('\n\n').map(part => /\{keychange: (\S+)\}/.exec(part)?.[1])
    assert.deepEqual(at, [undefined, 'D', undefined, 'C'])
    assert.deepEqual(
      new ChordProParser().parse(text).sections.map(section => section.key),
      [undefined, 'D', 'D', 'C']
    )
  })

  it('leaves out words written as chords, and gives the chords after the last word their place', () => {
    const verse = (...chords: string[]) =>
      chartOf([
        bar(1, 'Holy is the Lord', {
          section: 'VERSE',
          chords: [
            [0, 'C'],
            [2, 'come on'],
          ],
        }),
        ...chords.map((chord, i) => bar(i + 2, '', { chords: [[0, chord]] })),
      ]).split('\n')[2]
    const after = (...chords: string[]) =>
      chartOf([
        bar(1, 'Holy is the Lord', { section: 'VERSE', chords: [[0, 'C']] }),
        ...chords.map((chord, i) => bar(i + 2, '', { chords: [[0, chord]] })),
      ])
        .trimEnd()
        .split('\n')
        .slice(2)
    assert.equal(verse(), '[C]Holy is the Lord')
    assert.deepEqual(after('Am', 'F'), ['[C]Holy is the Lord [Am] [F]'])
    // (more than two are a line, or lines, of their own)
    const [words, ...own] = after('Am', 'F', 'G')
    assert.equal(words, '[C]Holy is the Lord')
    assert.deepEqual(own.join(' ').match(/\[\w+\]/g), ['[Am]', '[F]', '[G]'])
  })

  it('gives chords played between two lines to the end of the first, all but the one the next line begins on', () => {
    const chart = '{comment: Verse}\nHoly is the Lord\nGod of all time'
    const lines = (...chords: string[]) =>
      chartOf(
        [
          bar(1, 'Holy is the Lord', { section: 'VERSE', chords: [[0, 'C']] }),
          ...chords.map((chord, i) => bar(i + 2, '', { chords: [[0, chord]] })),
          bar(chords.length + 2, 'God of all time', { chords: [[0, 'G']] }),
        ],
        chart
      )
        .trimEnd()
        .split('\n')
        .slice(2)
    assert.deepEqual(lines(), ['[C]Holy is the Lord', '[G]God of all time'])
    assert.deepEqual(lines('Am', 'F'), ['[C]Holy is the Lord [Am] [F]', '[G]God of all time'])
    assert.deepEqual(lines('Am', 'F', 'D'), [
      '[C]Holy is the Lord',
      '[Am] [F] [D]',
      '[G]God of all time',
    ])
  })

  it('keeps a singer’s own words over an instrumental, and says that only its chords are shown', () => {
    const sheet = [
      bar(1, 'Holy is the Lord', { section: 'VERSE', chords: [[0, 'C']] }),
      bar(2, 'Oh we love You', { section: 'INSTRUMENTAL', chords: [[0, 'F']] }),
    ]
    const verse = '{comment: Verse}\n[C]Holy is the Lord\n'
    const shown = (chordpro: string | null) =>
      new ChordProParser().parse(chartOf(sheet, chordpro)).sections.map(each => each.chordsOnly)
    assert.deepEqual(shown(`${verse}\n{comment: Instrumental}\n[F]`), [undefined, true])
    assert.match(chartOf(sheet, verse), /\[F\]Oh we love You/)
    // (the song's own chart sings it)
    assert.deepEqual(shown(`${verse}\n{comment: Instrumental}\n[F]Oh we love You`), [
      undefined,
      undefined,
    ])
    assert.deepEqual(shown(`${verse}\n{comment: Instrumental}\n[F]Hear us sing a new song`), [
      undefined,
      undefined,
    ])
  })

  describe('in the order the sheet first sings them', () => {
    const direction = (kind: ScoreDirection['kind'], al: ScoreDirection['al'] = null) => ({
      directions: [{ kind, al, time: null, text: '' }],
    })
    /** The part of the sheet each section is, and the number it is kept under */
    const parts = (text: string) =>
      readChart(text).sections.map(({ part }) => `${part?.bar}/${part?.row}`)
    const places = (text: string) =>
      toParsedChart(readChart(text)).sections.map(({ place }, at) => place ?? at)

    it('has a verse after the chorus where it is sung, and each section kept by its place on the sheet (All Hail King Jesus)', () => {
      const text = chartOf([
        bar(
          1,
          'one two three four',
          {
            section: 'VERSE 1 - 3',
            repeatStart: true,
            barline: 'repeat-end',
            ...direction('segno'),
          },
          'five six sev en',
          'eight nine ten more'
        ),
        bar(2, 'Sing to Him now', { section: 'CHORUS' }),
        bar(3, 'Oh we love You', { section: 'TURNAROUND', ...direction('da-segno') }),
        bar(4, 'God of all time', { section: 'BRIDGE' }),
      ])
      assert.deepEqual(names(text), [
        'VERSE 1',
        'VERSE 2',
        'CHORUS',
        'TURNAROUND',
        'VERSE 3',
        'BRIDGE',
      ])
      assert.deepEqual(parts(text), ['1/1', '1/2', '2/1', '3/1', '1/3', '4/1'])
      assert.deepEqual(places(text), [0, 1, 3, 4, 2, 5])
      assert.deepEqual(new ChordProParser().parse(text), toParsedChart(readChart(text)))
    })

    it('leaves a section the sheet only plays the end of after the one it is written after', () => {
      // (a coda in the last bar of a box that is not come to but by it)
      const text = chartOf([
        bar(1, 'Holy is the Lord', { section: 'VERSE', ...direction('to-coda') }),
        bar(2, 'Sing to Him now', { section: 'CHORUS', ...direction('da-capo', 'coda') }),
        bar(3, 'God of all time', { section: 'BRIDGE' }),
        bar(4, 'now and ever more'),
        bar(5, 'Oh we love You'),
        bar(6, 'till He comes back', direction('coda')),
        bar(7, 'the end of it', { section: 'ENDING' }),
      ])
      assert.deepEqual(names(text), ['VERSE', 'CHORUS', 'BRIDGE', 'ENDING'])
    })

    it('says the key each section is in as the order goes', () => {
      const text = chartOf([
        bar(1, 'one two three four', { section: 'VERSE', repeatStart: true }, 'a b c d'),
        bar(2, 'Sing to Him now', { section: 'CHORUS', fifths: 2, barline: 'repeat-end' }),
      ])
      assert.deepEqual(
        new ChordProParser().parse(text).sections.map(({ label, key }) => [label, key]),
        [
          ['VERSE 1', undefined],
          ['CHORUS', 'D'],
          ['VERSE 2', 'C'],
        ]
      )
    })
  })

  it('is read back the same by both of the app’s readers', () => {
    const text = chartOf([
      bar(
        1,
        'Holy is the Lord',
        {
          section: 'VERSE',
          chords: [
            [0, 'C'],
            [2, 'G/B'],
          ],
        },
        'Mighty is the King'
      ),
      bar(2, 'Oh we love You', { section: 'INSTRUMENTAL', fifths: 2, chords: [[0, 'D']] }),
    ])
    const parsed = new ChordProParser().parse(text)
    assert.deepEqual(toParsedChart(readChart(text)), parsed)
    assert.deepEqual(
      parsed.sections.map(section => [section.label, section.key, section.chordsOnly]),
      [
        ['VERSE 1', undefined, undefined],
        ['INSTRUMENTAL', 'D', true],
        ['VERSE 2', 'C', undefined],
      ]
    )
  })
})
