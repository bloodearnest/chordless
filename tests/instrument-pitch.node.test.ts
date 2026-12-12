/** The pitch of a transposing instrument (src/js/instrument-pitch.ts) */
import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import fc from 'fast-check'
import {
  normalizePitch,
  PITCHES,
  pitchLabel,
  pitchSemitones,
  pitchShort,
} from '../src/js/instrument-pitch.ts'
import { noteToSemitone } from '../src/js/transpose.ts'

describe('instrument pitch', () => {
  test('is concert pitch, B♭, E♭ or F, and concert pitch for anything else', () => {
    assert.deepEqual(
      PITCHES.map(each => each.id),
      ['concert', 'bb', 'eb', 'f']
    )
    assert.equal(normalizePitch('eb'), 'eb')
    assert.equal(normalizePitch('nope'), 'concert')
    assert.equal(normalizePitch(null), 'concert')
    assert.equal(normalizePitch(undefined), 'concert')
  })

  test('moves the chords up as the instrument reads them: a whole step, a sixth, a fifth', () => {
    assert.equal(pitchSemitones('concert'), 0)
    assert.equal(pitchSemitones('bb'), 2)
    assert.equal(pitchSemitones('eb'), 9)
    assert.equal(pitchSemitones('f'), 7)
    assert.equal(pitchSemitones('nope'), 0)
  })

  test('is named in words, and short for the header', () => {
    assert.equal(pitchLabel('concert'), 'Concert pitch')
    assert.equal(pitchLabel('eb'), 'E♭ (alto or baritone sax)')
    assert.equal(pitchShort('concert'), 'Concert')
    assert.equal(pitchShort('bb'), 'B♭')
    assert.equal(pitchShort('eb'), 'E♭')
    assert.equal(pitchShort('f'), 'F')
    assert.equal(pitchShort('nope'), 'Concert')
  })
})

test('an instrument reads up as far as its name is below C, and anything stored is one of the four', () => {
  // (a B♭ instrument's C sounds B♭, two below: so it reads two up. Worked out from the name, not the table)
  for (const option of PITCHES) {
    const name = pitchShort(option.id).replace('♭', 'b')
    const below = option.id === 'concert' ? 0 : (12 - noteToSemitone(name)) % 12
    assert.equal(option.semitones, below, option.id)
  }
  fc.assert(
    fc.property(
      fc.oneof(fc.anything(), fc.constantFrom(...PITCHES.map(each => each.id))),
      value => {
        const pitch = normalizePitch(value)
        assert.ok(PITCHES.some(each => each.id === pitch))
        assert.equal(pitchSemitones(value), pitchSemitones(pitch))
        assert.equal(pitchLabel(value), pitchLabel(pitch))
      }
    ),
    {
      numRuns: Number(process.env.CHORDLESS_FUZZ_RUNS ?? 1000),
      seed: Number(process.env.CHORDLESS_FUZZ_SEED ?? 20261211),
    }
  )
})
