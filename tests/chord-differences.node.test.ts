/** How many chords of a chart are not another's (docs/PDF_CHARTS.md, "How different") */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { chordDifferences, closestByWords } from '../src/js/chart/chord-differences.ts'

const MINE = `{key: G}
{comment: Verse 1}
[G]The river runs a[C]way to[D]day
[Em]Over the [D/F#]mountain and [G]under the [C]sky

{comment: Chorus}
[G]Carry me [Am7]home to[D]night`

const count = (chart: string, other = MINE) => chordDifferences(other, chart).count

test('the same chords are no difference, in another key either', () => {
  assert.deepEqual(chordDifferences(MINE, MINE), {
    count: 0,
    places: [],
    lines: { same: 3, all: 3 },
  })
  assert.equal(
    count(
      '[A]The river runs a[D]way to[E]day\n[F#m]Over the [E/G#]mountain and [A]under the [D]sky'
    ),
    0
  )
})

test('chords left out, and those typed a syllable or two late, are no difference', () => {
  assert.equal(count('The river runs [C]away today\nOver the mountain [G]and under the [C]sky'), 0)
  // (over the end of the line, into the next)
  assert.equal(count('Over the [Em]mountain'), 0)
  assert.equal(count('[G]Carry me [Am7]home tonight [D]'), 0)
})

test('another chord is a difference, and says which word it is on', () => {
  const { count, places } = chordDifferences(MINE, '[G]The river runs a[F]way to[D]day [Bb]')
  assert.equal(count, 2)
  assert.deepEqual(places, [
    { chord: 'F', word: 'away' },
    { chord: 'Bb', word: '' },
  ])
})

test('a relative minor or major is half a difference, and a chord on the same bass is none', () => {
  assert.equal(count('[G]The river runs a[Am]way to[D]day'), 0.5)
  assert.equal(count('[G]Over the [F#m]mountain and [G]under the [C]sky'), 0.5)
  assert.equal(count('[G]Carry me [Cmaj7]home to[D]night'), 0.5)
  // (minor for major, of the same note, is another chord)
  assert.equal(count('[G]The river runs a[Cm]way to[D]day'), 1)
})

test('a line that is sung again is counted once', () => {
  const line = '[G]The river runs a[F]way to[D]day'
  assert.equal(count([line, line, line].join('\n')), 1)
  // (and as it is where it is most like the other)
  assert.equal(count(`${line}\n[G]The river runs a[C]way to[D]day`), 0)
})

test('lines the other does not have, and those too short to say anything, are not compared', () => {
  const { count, lines } = chordDifferences(
    MINE,
    '[F]Something else is sung\n[F]Oh [F#]yes\n[1]Carry me home tonight'
  )
  assert.equal(count, 0)
  assert.deepEqual(lines, { same: 1, all: 2 })
})

test('the chart that has the words of most of the lines is the closest', () => {
  const texts = [
    { text: '[C]Nothing of the kind', of: 'other' },
    { text: MINE, of: 'mine' },
    { text: 'Carry me home tonight', of: 'one line' },
  ]
  assert.deepEqual(closestByWords(`${MINE}\nSomething else is sung`, texts), {
    of: 'mine',
    share: 0.75,
  })
  assert.equal(closestByWords('Not one of these words', texts), null)
  assert.equal(closestByWords('[G] [C]', texts), null)
})

test('either chart can be the one that leaves out sections, but not down to a line or two', () => {
  const long = Array.from({ length: 12 }, (_, i) => `The ${'abcdefghijkl'[i]} line of a long song`)
  const [some, few] = [long.slice(3, 7).join('\n'), long.slice(3, 5).join('\n')]
  const whole = long.join('\n')
  assert.deepEqual(closestByWords(whole, [{ text: some, of: 'some' }]), { of: 'some', share: 1 })
  assert.equal(closestByWords(some, [{ text: whole, of: 'whole' }])?.share, 1)
  assert.equal(closestByWords(whole, [{ text: few, of: 'few' }])?.share, 2 / 12)
})
