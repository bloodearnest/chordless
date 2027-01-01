/** A chord as a person types it, and in the key of the sheet (src/js/chart/typed-chord.ts) */
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import * as fc from 'fast-check'
import {
  convertChordToNashville,
  type NashvilleMinor,
  noteToSemitone,
  parseChord,
  transposeChordBySemitones,
  transposeKeyName,
} from '../src/js/chart/transpose.ts'
import { asWritten, type ChordFrame, readTyped } from '../src/js/chart/typed-chord.ts'

const frame = (key: string, over: Partial<ChordFrame> = {}): ChordFrame => ({
  key,
  capo: 0,
  nashville: false,
  nashvilleMinor: 'relative-major',
  ...over,
})

describe('a chord that is typed', () => {
  it('is written as chords are, however it is typed', () => {
    for (const [typed, chord] of [
      ['am7', 'Am7'],
      [' G / b ', 'G/B'],
      ['bb', 'Bb'],
      ['B♭maj7', 'Bbmaj7'],
      ['f♯m7b5', 'F#m7b5'],
      ['C(add9)', 'C(add9)'],
      ['E7#9', 'E7#9'],
      ['asus4', 'Asus4'],
      ['Dm7(b5)', 'Dm7(b5)'],
      ['(c/e)', '(C/E)'],
      ['(Gm7)', '(Gm7)'],
      ['nc', 'N.C.'],
      ['N.C.', 'N.C.'],
      ['4', '4'],
      ['6m7/1', '6m7/1'],
    ])
      assert.equal(readTyped(typed as string), chord)
  })

  it('is none where it is a word, or nothing', () => {
    for (const typed of [
      '',
      ' ',
      'hello',
      'Bridge',
      'Cat',
      'H',
      'G/',
      'G/x',
      'G/B/D',
      'C6/9',
      '|',
      '8',
      '4th',
      '(hello)',
      '()',
    ])
      assert.equal(readTyped(typed), null, typed)
  })

  it('is told from a long text that is nearly one at once', () => {
    const started = performance.now()
    assert.equal(readTyped(`C${'mino'.repeat(10_000)}!`), null)
    assert.ok(performance.now() - started < 1000)
  })
})

describe('a typed chord on the sheet', () => {
  it('is in the sheet’s key, named as that key names its notes', () => {
    // (shown in A, written in G; and in Eb, written in D)
    assert.equal(asWritten('F#m7', frame('A'), -2), 'Em7')
    assert.equal(asWritten('Bb/D', frame('Eb'), -1), 'A/C#')
    assert.equal(asWritten('C#m', frame('E'), 0), 'C#m')
    assert.equal(asWritten('(D/F#)', frame('A'), -2), '(C/E)')
    assert.equal(asWritten('N.C.', frame('A'), -2), 'N.C.')
  })

  it('is what a person with a capo hears, and a number of the key it is shown in', () => {
    // (a capo on 2: shapes of G are heard in A, which the sheet has in C)
    assert.equal(asWritten('Em', frame('A', { capo: 2 }), 3), 'Am')
    assert.equal(asWritten('6m', frame('A', { capo: 2, nashville: true }), 3), 'Am')
    assert.equal(asWritten('6m', frame('A', { capo: 2 }), 3), 'Am')
    // (someone who sees numbers and types a name has no capo in what they see)
    assert.equal(asWritten('F#m', frame('A', { capo: 2, nashville: true }), 3), 'Am')
    assert.equal(asWritten('1m', frame('Am', { nashvilleMinor: 'tonic' }), 0), 'Am')
  })

  it('is shown again as the notes that were typed, in any key, capo or numbers', async () => {
    const keys = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B', 'Am', 'C#m']
    const notes = ['C', 'C#', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B']
    const note = fc.constantFrom(...notes)
    await fc.assert(
      fc.property(
        note,
        fc.constantFrom('', 'm7', 'sus4', 'maj7', '7#9'),
        fc.option(note, { nil: null }),
        fc.constantFrom(...keys),
        fc.integer({ min: 0, max: 11 }),
        fc.integer({ min: -11, max: 11 }),
        fc.boolean(),
        fc.constantFrom<NashvilleMinor>('relative-major', 'tonic'),
        (root, quality, bass, key, capo, semitones, nashville, nashvilleMinor) => {
          const typed = `${root}${quality}${bass ? `/${bass}` : ''}`
          const sheet = asWritten(typed, frame(key, { capo, nashville, nashvilleMinor }), semitones)
          // (as the page has it: moved to the setlist's key, and then shown for the capo, or as a number)
          const heard = transposeChordBySemitones(sheet, -semitones, key).chord
          const sameAs = (a: string, b: string) => {
            const [x, y] = [parseChord(a), parseChord(b)]
            assert.equal(x.extensions, y.extensions)
            assert.equal(noteToSemitone(x.root as string), noteToSemitone(y.root as string))
            assert.equal(x.bass && noteToSemitone(x.bass), y.bass && noteToSemitone(y.bass))
          }
          if (nashville) {
            sameAs(heard, typed)
            const number = convertChordToNashville(heard, key, nashvilleMinor)
            sameAs(asWritten(number, frame(key, { nashville, nashvilleMinor }), semitones), sheet)
          } else
            sameAs(
              transposeChordBySemitones(heard, -capo, transposeKeyName(key, -capo)).chord,
              typed
            )
        }
      )
    )
  })
})
