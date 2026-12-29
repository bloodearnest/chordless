import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { describeScore, layoutScore, sumScores } from '../src/js/chart/chart-layout-score.ts'

const AUTHORED =
  '{comment: Verse}\nHoly is the Lord\nGod almighty\n\n{comment: Chorus}\nOur God reigns'

describe('layoutScore', () => {
  it('scores a chart that is the same as all of it', () => {
    const score = layoutScore(AUTHORED, AUTHORED)
    assert.equal(score.lines, 3)
    assert.equal(score.linesExact, 3)
    assert.equal(score.breaksWanted, 1)
    assert.equal(score.breaksRight, 1)
    assert.equal(score.sections, 2)
    assert.equal(score.sectionsNamed, 2)
    assert.equal(score.pairs, 6)
    assert.equal(score.pairsFound, 6)
  })

  it('counts lines cut in another place, and sections with another name', () => {
    const generated =
      '{comment: VERSE}\nHoly is the Lord God almighty\n\n{comment: Chorus}\nOur God reigns'
    const score = layoutScore(AUTHORED, generated)
    assert.equal(score.linesExact, 1)
    assert.equal(score.breaksMade, 0)
    assert.equal(score.breaksRight, 0)
    assert.equal(score.sectionsNamed, 1)
    // (every pair of words that the authored chart has in a line is still in a line)
    assert.equal(score.pairsFound, 6)
    // (it made no line end, so none of the ones it made is right)
    assert.match(describeScore(score), /line ends F1 0\.000/)
  })

  it('does not count a section with no words', () => {
    const score = layoutScore('{comment: Intro}\n\n{comment: Verse}\nHoly is\n', AUTHORED)
    assert.equal(score.sections, 1)
  })

  it('scores nothing for a chart with nothing', () => {
    const score = layoutScore('', AUTHORED)
    assert.equal(score.lines, 0)
    assert.equal(
      describeScore(score),
      'lines exactly - | line ends F1 0.000 | section names - | word pairs -'
    )
  })
})

describe('sumScores and describeScore', () => {
  it('adds the scores of songs and says them in words', () => {
    const one = layoutScore(AUTHORED, AUTHORED)
    const total = sumScores([one, one])
    assert.equal(total.lines, 6)
    assert.equal(
      describeScore(total),
      'lines exactly 100.0% | line ends F1 1.000 | section names 100.0% | word pairs 100.0%'
    )
  })
})
