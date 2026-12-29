/** Reading a direction's text (src/js/score/score-directions.ts) */
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { isSingerMark, isTempoMark, parseDirection } from '../src/js/score/score-directions.ts'

describe('jump directions', () => {
  it('reads D.S. and D.C. with the place they go to, a segno and a coda from their signs', () => {
    const d = (text: string) => parseDirection(text)
    assert.deepEqual(d('D.S. al Coda'), {
      kind: 'da-segno',
      al: 'coda',
      time: null,
      text: 'D.S. al Coda',
    })
    assert.deepEqual(d('D.C. al Fine'), {
      kind: 'da-capo',
      al: 'fine',
      time: null,
      text: 'D.C. al Fine',
    })
    assert.equal(d('D.S.')?.al, null)
    assert.equal(d('Fine')?.kind, 'fine')
    assert.equal(d('\ue047')?.kind, 'segno')
    assert.equal(d('\ue048')?.kind, 'coda')
    assert.equal(d('Coda')?.kind, 'coda')
    assert.equal(d('Segno')?.kind, 'segno')
  })

  it('reads "2nd time to Coda" with its pass, and keeps plain instructions as text', () => {
    assert.deepEqual(parseDirection('2nd time to Coda\ue048'), {
      kind: 'to-coda',
      al: null,
      time: 2,
      text: '2nd time to Coda',
    })
    // (the last of three is the third)
    assert.deepEqual(parseDirection('Repeat 3x Last time to Coda'), {
      kind: 'to-coda',
      al: null,
      time: 3,
      text: 'Repeat 3x Last time to Coda',
    })
    assert.equal(parseDirection('Last time to Coda')?.time, null)
    assert.deepEqual(parseDirection('Play 3 times'), {
      kind: 'text',
      al: null,
      time: null,
      text: 'Play 3 times',
    })
    assert.equal(parseDirection('(2nd x a cappella)')?.kind, 'text')
    // (what to play after a jump is not a jump)
    assert.equal(parseDirection('(Br. 2 after D.S.)')?.kind, 'text')
    assert.equal(parseDirection('(Chorus after D.C.)')?.kind, 'text')
    assert.equal(parseDirection('13'), null)
    assert.equal(parseDirection('  '), null)
    assert.equal(parseDirection('\ue1d5'), null)
  })
})

it('a tempo mark is "= 74", with or without the note before it, which the music font may give as a stray character', () => {
  for (const text of ['=74', '= 74', '♩ = 74', '텞 =74', ' ♪= 120 '])
    assert.equal(isTempoMark(text), true, text)
  // (a section's name, an ending's number, a direction: none is)
  for (const text of ['VERSE 1', 'CHORUS 1 & 2', 'A =74', '= fast', '1.', '', 'x=74y'])
    assert.equal(isTempoMark(text), false, text)
})

it('a mark of who sings is the group and a colon: "Men:", "All:", never a section’s name', () => {
  for (const text of [
    'Men:',
    'All:',
    'Women:',
    ' ladies : ',
    'Choir:',
    'Worship Leader:',
    'Men only:',
  ])
    assert.equal(isSingerMark(text), true, text)
  for (const text of ['VERSE 1', 'CHORUS 1 & 2', 'All', 'Men', 'TAG:', 'All the earth:', ''])
    assert.equal(isSingerMark(text), false, text)
})
