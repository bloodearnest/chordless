/** Who made a song, as its chart says (src/js/chart/credits.ts): every line of it, with who arranged it apart from the writers */
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { readChart, toParsedChart } from '../src/js/chart/chart-read.ts'
import { creditsOf, ownOf } from '../src/js/chart/credits.ts'
import { ChordProParser } from '../src/js/chart/parser.ts'

/** The credits both readers of a chart give */
const credits = (...lines: string[]) => {
  const text = `${lines.join('\n')}\n\n{comment: Verse}\n[C]Holy`
  const { artist, arranger } = new ChordProParser().parse(text).metadata
  const other = toParsedChart(readChart(text)).metadata
  assert.deepEqual([other.artist, other.arranger], [artist, arranger])
  return { artist, arranger }
}

describe('who made a song', () => {
  it('is every line that says so, and not the last alone', () => {
    assert.deepEqual(
      credits(
        '{artist: Translated from Latin by C. Frederick Oakeley, Music by John Francis Wade}',
        '{artist: Arranged by William Henry Monk}'
      ),
      {
        artist: 'Translated from Latin by C. Frederick Oakeley, Music by John Francis Wade',
        arranger: 'William Henry Monk',
      }
    )
    assert.deepEqual(credits('{artist: Words by A}', '{artist: Music by B, C}'), {
      artist: 'Words by A, Music by B, C',
      arranger: undefined,
    })
  })

  it('knows an arranger in the writers’ line, and a directive for one, and says each once', () => {
    assert.equal(credits('{artist: A, Arr. by B}').arranger, 'B')
    assert.deepEqual(credits('{artist: Arranged by B}', '{arranger: B}', '{arranger: C}'), {
      artist: undefined,
      arranger: 'B, C',
    })
    // (who wrote the words and the arrangement is a writer)
    assert.equal(credits('{artist: Words and Arrangement by A}').arranger, undefined)
  })

  it('leaves out a note beside the names, and keeps a line with none as it is', () => {
    assert.equal(
      credits('{artist: Jennie Lee Riddle}', '{artist: (Note: it is in D)}').artist,
      'Jennie Lee Riddle'
    )
    assert.equal(credits('{artist: (traditional)}').artist, '(traditional)')
    assert.equal(credits('{artist:}').artist, '')
  })

  it('is read apart from a record that has them as one', () => {
    assert.deepEqual(creditsOf('Arranged by B'), { arranger: 'B' })
    assert.deepEqual(creditsOf('A'), { artist: 'A' })
    assert.deepEqual(creditsOf(null), {})
  })
})

describe('what a chart says of itself', () => {
  it('is its CCLI number, from its notice or its directive, and its arranger', () => {
    assert.deepEqual(ownOf('{title: T}\n{ccli: 111}\n{artist: Arranged by B}'), {
      ccli: '111',
      arranger: 'B',
    })
    assert.equal(ownOf('{ccli: 111}\n\nCCLI Song # 222\n').ccli, '222')
    assert.deepEqual(ownOf('{ccli: none}'), { ccli: null, arranger: null })
    assert.deepEqual(ownOf(''), { ccli: null, arranger: null })
  })
})
