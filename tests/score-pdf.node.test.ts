/** The signs of a lead sheet's page read from its drawing (src/js/score/score-pdf.ts) */
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  type Glyph,
  inColumns,
  type Line,
  placeText,
  type Staff,
  signsOf,
} from '../src/js/score/score-pdf.ts'
import { readScoreTrees } from '../src/js/score/score-read.ts'

describe('repeat signs and endings on a page', () => {
  const staff = (x0: number, x1: number, top: number, sys = 0): Staff & { sys: number } => ({
    x0,
    x1,
    ys: [0, 1, 2, 3, 4].map(i => top + i * 180),
    sys,
  })
  const barLine = (x: number, top: number, width = 27): Line => ({
    x1: x,
    y1: top,
    x2: x,
    y2: top + 720,
    width,
  })
  const dots = (x: number, top: number): Glyph[] =>
    [top + 270, top + 450].map(y => ({ code: 'E1E7', x, y, scale: 1, used: false }))
  const unit = { a: 1, e: 0, f: 0 }
  const run = (text: string, x: number, y: number) => ({
    text,
    x0: x,
    x1: x + 100,
    y,
    size: 10,
    bold: false,
    italic: false,
  })

  it('reads dots before a thick line as the end of a repeat, and a double or final bar', () => {
    const [a, b, c] = [staff(0, 4000, 1000), staff(4000, 8000, 1000), staff(8000, 12000, 1000)]
    const lines = [
      barLine(3800, 1000), // thin
      barLine(3900, 1000, 90), // thick: dots before it
      barLine(7928, 1000),
      barLine(8000, 1000), // two thin ones
      barLine(11900, 1000),
      barLine(12000, 1000, 90), // thin then thick, no dots: final
    ]
    const signs = signsOf([a, b, c], lines, dots(3600, 1000), [], unit)
    assert.equal(signs.get(a)?.bar, 'repeat-end')
    assert.equal(signs.get(b)?.bar, 'double')
    assert.equal(signs.get(c)?.bar, 'final')
    assert.equal(signs.get(a)?.repeatStart, false)
  })

  it('reads dots after a thick line as the start of a repeat, on the next system when at the end of one', () => {
    const [a, b] = [staff(0, 4000, 1000, 0), staff(0, 4000, 3000, 1)]
    // |: in the middle of a measure's left edge, and one drawn at the end of the first system
    const lines = [barLine(3700, 1000, 90), barLine(3800, 1000), barLine(4000, 1000)]
    const signs = signsOf([a, b], lines, dots(3860, 1000), [], unit)
    assert.equal(signs.get(a)?.repeatStart, false)
    assert.equal(signs.get(b)?.repeatStart, true)
    assert.equal(signs.get(a)?.bar, 'single')
    const left = signsOf(
      [b],
      [barLine(300, 3000, 90), barLine(400, 3000)],
      dots(460, 3000),
      [],
      unit
    )
    assert.equal(left.get(b)?.repeatStart, true)
  })

  it('reads a numbered ending: a line over the measures, a hook down at its left and right ends', () => {
    const [a, b, c] = [staff(0, 4000, 3000), staff(4000, 8000, 3000), staff(8000, 12000, 3000)]
    const line = (x1: number, x2: number): Line => ({ x1, y1: 2000, x2, y2: 2000, width: 13 })
    const hook = (x: number): Line => ({ x1: x, y1: 2000, x2: x, y2: 2328, width: 13 })
    const lines = [
      line(4000, 7900),
      hook(4000),
      hook(7900), // closed: "1"
      line(8000, 12000),
      hook(8000), // open: "2,3"
    ]
    const runs = [run('1', 4073, 2328), run('2, 3', 8073, 2328), run('7', 100, 2328)]
    const signs = signsOf([a, b, c], lines, [], runs, unit)
    assert.equal(signs.get(a)?.ending, null)
    assert.deepEqual(signs.get(b)?.ending, { label: '1', start: true, stop: true, closed: true })
    assert.deepEqual(signs.get(c)?.ending, {
      label: '2,3',
      start: true,
      stop: true,
      closed: false,
    })
  })
})

describe('the newer cases of signs and names (found in the church library’s sheets)', () => {
  const staff = (x0: number, x1: number, top: number, sys = 0): Staff & { sys: number } => ({
    x0,
    x1,
    ys: [0, 1, 2, 3, 4].map(i => top + i * 180),
    sys,
  })
  const unit = { a: 1, e: 0, f: 0 }
  const run = (text: string, x: number, y: number, bold = false) => ({
    text,
    x0: x,
    x1: x + 100 * text.length,
    y,
    size: 400,
    bold,
    italic: false,
  })
  const line = (x1: number, x2: number, y: number): Line => ({ x1, y1: y, x2, y2: y, width: 13 })
  const hook = (x: number, y: number): Line => ({ x1: x, y1: y, x2: x, y2: y + 328, width: 13 })

  it('reads an ending whose bracket sits higher over its staff, with a section’s name over the same bar', () => {
    // (Great Are You Lord: 1,814 over the staff)
    const [a, b] = [staff(0, 4000, 3000), staff(4000, 8000, 3000)]
    const signs = signsOf(
      [a, b],
      [line(4000, 7900, 1186), hook(4000, 1186), hook(7900, 1186)],
      [],
      [run('1', 4073, 1514)],
      unit
    )
    assert.deepEqual(signs.get(b)?.ending, { label: '1', start: true, stop: true, closed: true })
  })

  it('reads a 1st and 2nd ending higher still, over chords and two rows of words: 2,412 over the staff', () => {
    // (Saviour Of The World's bridge)
    const [a, b, c] = [staff(0, 4000, 3000), staff(4000, 8000, 3000), staff(8000, 12000, 3000)]
    const signs = signsOf(
      [a, b, c],
      [
        line(4000, 7900, 588),
        hook(4000, 588),
        hook(7900, 588),
        line(8000, 11900, 588),
        hook(8000, 588),
        hook(11900, 588),
      ],
      [],
      [run('1', 4073, 916), run('2', 8073, 916)],
      unit
    )
    assert.deepEqual(
      [signs.get(a)?.ending, signs.get(b)?.ending?.label, signs.get(c)?.ending?.label],
      [null, '1', '2']
    )
  })

  it('reads an ending on over the start of the next system, where its bracket has no hook', () => {
    const [a, b] = [staff(0, 4000, 3000, 0), staff(4000, 8000, 3000, 0)]
    const [c, d, e] = [
      staff(0, 4000, 7000, 1),
      staff(4000, 8000, 7000, 1),
      staff(8000, 12000, 7000, 1),
    ]
    const lines = [
      line(4000, 8000, 2000),
      hook(4000, 2000), // the "1" starts over b, and runs off the end of its system, open
      line(600, 7900, 6000),
      hook(7900, 6000), // and goes on over c and d, closed at d's end: no hook at its left
    ]
    const signs = signsOf([a, b, c, d, e], lines, [], [run('1', 4073, 2328)], unit)
    assert.deepEqual(signs.get(b)?.ending, { label: '1', start: true, stop: false, closed: false })
    assert.deepEqual(signs.get(c)?.ending, { label: '1', start: false, stop: false, closed: true })
    assert.deepEqual(signs.get(d)?.ending, { label: '1', start: false, stop: true, closed: true })
    assert.equal(signs.get(e)?.ending, null)
  })

  it('ends an open ending at the end of its system where the next has no bracket going on', () => {
    const [a, b] = [staff(0, 4000, 3000, 0), staff(4000, 8000, 3000, 0)]
    const c = staff(0, 4000, 7000, 1)
    const signs = signsOf(
      [a, b, c],
      [line(4000, 8000, 2000), hook(4000, 2000)],
      [],
      [run('1', 4073, 2328)],
      unit
    )
    assert.deepEqual(signs.get(b)?.ending, { label: '1', start: true, stop: true, closed: false })
    assert.equal(signs.get(c)?.ending, null)
  })

  it('does not take the line of the staff above for an ending going on over the next system', () => {
    // (Thanksgiving: its INTRO's 2nd ending ends its first system, open, and its VERSE 1 has no bracket over it; the staff above's
    // bottom line is 2,562 over it, which has no hook either)
    const [a, b] = [staff(0, 4000, 3000, 0), staff(4000, 8000, 3000, 0)]
    const c = staff(0, 4000, 5500, 1)
    const signs = signsOf(
      [a, b, c],
      [line(4000, 8000, 2000), hook(4000, 2000), line(0, 4000, 3720)],
      [],
      [run('2', 4073, 2328)],
      unit
    )
    assert.deepEqual(signs.get(b)?.ending, { label: '2', start: true, stop: true, closed: false })
    assert.equal(signs.get(c)?.ending, null)
  })

  it('joins a section’s name whose last word runs past the last staff of its line: INSTRUMENTAL 1', () => {
    const s = staff(0, 19000, 20000)
    const { perStaff } = placeText(
      [
        // (the name's words as the reader has them, a space apart; and an ending's number, a bare one, elsewhere)
        { ...run('INSTRUMENTAL', 15200, 18100, true), x1: 19250 },
        run('1', 19400, 18100, true),
        run('1', 7500, 19000, true),
      ],
      [s],
      [],
      unit,
      new Set(),
      () => []
    )
    const names = (perStaff.get(s)?.marks ?? [])
      .filter(mark => mark.attrs.class === 'reh')
      .map(mark => mark.children[0]?.text)
    assert.deepEqual(names, ['INSTRUMENTAL 1'])
  })

  it('reads "Men:" and "All:", who sings, as no section’s name', () => {
    // (You Are Holy (Prince Of Peace): the men's and the women's counter-melodies, then all for the last line)
    const s = staff(0, 19000, 20000)
    const { perStaff } = placeText(
      [
        run('Men:', 1200, 18100, true),
        run('CHORUS', 6000, 18100, true),
        run('All:', 12000, 18100, true),
      ],
      [s],
      [],
      unit,
      new Set(),
      () => []
    )
    const names = (perStaff.get(s)?.marks ?? [])
      .filter(mark => mark.attrs.class === 'reh')
      .map(mark => mark.children[0]?.text)
    assert.deepEqual(names, ['CHORUS'])
  })
})

describe('the credits above the music', () => {
  /** Words along a line from `x`, a letter 100 wide and a space 80, as a sheet sets them */
  const words = (text: string, x: number, y: number) =>
    text.split(' ').map(word => {
      const placed = { text: word, x0: x, x1: x + word.length * 100, y }
      x = placed.x1 + 80
      return placed
    })
  const read = (...lines: ReturnType<typeof words>[]) =>
    inColumns(lines.flat().sort((a, b) => a.y - b.y || a.x0 - b.x0)).map(column => {
      const heights = [...new Set(column.map(word => Math.round(word.y / 100)))]
      return heights.map(height =>
        column
          .filter(word => Math.round(word.y / 100) === height)
          .map(word => word.text)
          .join(' ')
      )
    })

  it('are read a column at a time where two are side by side, with what is above them first', () => {
    assert.deepEqual(
      read(
        words('(based on a recording)', 6000, 700),
        words('Words by', 0, 900),
        words('Music by', 18000, 900),
        words('Ann Writer', 0, 1200),
        words('Ben Composer', 17500, 1200)
      ),
      [['(based on a recording)'], ['Words by', 'Ann Writer'], ['Music by', 'Ben Composer']]
    )
  })

  it('may have more than one at the left, over the last of which is the right one', () => {
    assert.deepEqual(
      read(
        words('Words by', 0, 700),
        words('Ann Writer', 0, 1000),
        words('Arranged by', 0, 1200),
        words('Music by', 18000, 1200),
        words('Cat Arranger', 0, 1500),
        words('Ben Composer', 17500, 1500),
        words('and Dan', 18000, 1800)
      ),
      [
        ['Words by', 'Ann Writer'],
        ['Arranged by', 'Cat Arranger'],
        ['Music by', 'Ben Composer', 'and Dan'],
      ]
    )
  })

  it('are told apart where long names overlap, and where one is set a hair higher', () => {
    const long = 'Ann Writer and Someone Whose Name Is Long'
    const [left] = [words(long, 0, 1200)]
    assert.deepEqual(
      read(
        words('Words by', 0, 903),
        words('Music by', 18000, 900),
        left,
        words('Ben Composer', (left.at(-1)?.x1 ?? 0) - 300, 1200)
      ),
      [[], ['Words by', long], ['Music by', 'Ben Composer']]
    )
  })

  it('are kept when a page says one twice, and once when every page does', () => {
    const page = (...lines: string[]) => ({
      name: 'g',
      attrs: { class: 'pgHead' },
      text: '',
      children: lines.map(text => ({ name: 'text', attrs: { class: 'text' }, text, children: [] })),
    })
    const root = (head: ReturnType<typeof page>) => ({
      name: 'svg',
      attrs: {},
      text: '',
      children: [head],
    })
    const { notice } = readScoreTrees([
      root(page('A Hymn', 'Music by', 'Ann', 'Music by', 'Ben')),
      root(page('A Hymn', 'The terms')),
    ])
    assert.deepEqual(notice, ['A Hymn', 'Music by', 'Ann', 'Music by', 'Ben', 'The terms'])
  })

  it('are left as they are where there is one', () => {
    const [above, ...columns] = read(
      words('Words and Music by', 9000, 900),
      words('Ann Writer', 9000, 1200)
    )
    assert.deepEqual(above, ['Words and Music by', 'Ann Writer'])
    assert.deepEqual(columns, [[], []])
  })
})
