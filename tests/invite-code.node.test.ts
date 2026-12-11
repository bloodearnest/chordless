/**
 * An invite's code (src/js/invite-code.ts). The properties: however a person types a short code (any case, spaces
 * and dashes between its characters, space around it), it is that code; what is read is always a code, and reads as
 * itself again; a code as shown reads back as the code. Seeded, so every run is the same. To look further:
 *   CHORDLESS_FUZZ_RUNS=20000 CHORDLESS_FUZZ_SEED=$RANDOM just test-node tests/invite-code.node.test.ts
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import fc from 'fast-check'
import {
  isShortInviteCode,
  newShortCode,
  normalizeInviteCode,
  SHORT_CODE_LENGTH,
  showInviteCode,
} from '../src/js/invite-code.ts'

const params = {
  numRuns: Number(process.env.CHORDLESS_FUZZ_RUNS ?? 1000),
  seed: Number(process.env.CHORDLESS_FUZZ_SEED ?? 20261211),
}

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const shortCode = fc.string({ unit: fc.constantFrom(...ALPHABET), minLength: 8, maxLength: 8 })
const longCode = fc.string({
  unit: fc.constantFrom(...'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-'),
  minLength: 16,
  maxLength: 64,
})
const space = fc.constantFrom(' ', '\t', '\n', '\u00a0')

/** A short code as a person might type it: either case, and spaces or dashes between its characters */
const typed = shortCode.chain(code =>
  fc
    .tuple(
      fc.array(fc.boolean(), { minLength: 8, maxLength: 8 }),
      fc.array(fc.string({ unit: fc.constantFrom(' ', '-'), maxLength: 3 }), {
        minLength: 8,
        maxLength: 8,
      }),
      fc.string({ unit: space, maxLength: 2 }),
      fc.string({ unit: space, maxLength: 2 })
    )
    .map(([lower, gaps, before, after]) => ({
      code,
      text: `${before}${[...code].map((char, n) => (n ? gaps[n] : '') + (lower[n] ? char.toLowerCase() : char)).join('')}${after}`,
    }))
)

test('a short code is the same code however it is typed', () => {
  fc.assert(
    fc.property(typed, ({ code, text }) => {
      assert.equal(normalizeInviteCode(text), code)
    }),
    params
  )
})

test('what is read from any text is a code, and reads as itself again', () => {
  fc.assert(
    fc.property(
      fc.oneof(
        fc.string(),
        longCode,
        typed.map(each => each.text)
      ),
      text => {
        const code = normalizeInviteCode(text)
        if (code === null) return
        assert.ok(isShortInviteCode(code) || /^[\w-]{16,64}$/.test(code), code)
        assert.equal(normalizeInviteCode(code), code)
      }
    ),
    params
  )
})

test('a code as it is shown reads back as the code, and an older long one is left as it is', () => {
  fc.assert(
    fc.property(fc.oneof(shortCode, longCode), code => {
      assert.equal(normalizeInviteCode(showInviteCode(code)), code)
      assert.equal(normalizeInviteCode(code), code)
    }),
    params
  )
})

test('a new short code is 8 characters with nothing that looks like another (no 0, O, 1, I)', () => {
  const seen = new Set<string>()
  for (let i = 0; i < 500; i++) {
    const code = newShortCode()
    assert.equal(code.length, SHORT_CODE_LENGTH)
    assert.match(code, /^[A-HJ-NP-Z2-9]{8}$/)
    seen.add(code)
  }
  assert.ok(seen.size > 495, 'codes are random')
})

test('every character of the alphabet is made, and none more often than chance allows', () => {
  const counts = new Map<string, number>()
  for (let i = 0; i < 4000; i++)
    for (const char of newShortCode()) counts.set(char, (counts.get(char) ?? 0) + 1)
  assert.equal(counts.size, 32)
  // (32000 characters over 32: 1000 each, give or take chance)
  for (const n of counts.values()) assert.ok(n > 800 && n < 1200, String(n))
})

test('a typed code is the same code whatever its case, spaces and dashes', () => {
  // (the last is long enough to look like an older long code: found by the property above)
  for (const typed of [
    'KXR7M2QD',
    'kxr7m2qd',
    'KXR7-M2QD',
    ' kxr7 m2qd ',
    'kxr7-m2qd\n',
    'K--X--R-7--M2-QD',
  ])
    assert.equal(normalizeInviteCode(typed), 'KXR7M2QD', typed)
})

test('text that is not a code is none, and an older long code is left as it is', () => {
  for (const typed of ['', 'KXR7M2Q', 'KXR7M2QDX', 'KXR70M2Q', 'KXR1M2QD', 'KXR7_M2QD', 'KX R7 M2'])
    assert.equal(normalizeInviteCode(typed), null, typed)
  // (128 bits as URL-safe text: its case matters)
  const long = 'Ab3_dE-gH1jK2mN4pQ6rSt'
  assert.equal(normalizeInviteCode(long), long)
  assert.equal(isShortInviteCode(long), false)
  assert.equal(isShortInviteCode('KXR7M2QD'), true)
})

test('a short code is shown in two halves, and a long one as it is', () => {
  assert.equal(showInviteCode('KXR7M2QD'), 'KXR7-M2QD')
  assert.equal(showInviteCode('Ab3_dE-gH1jK2mN4pQ6rSt'), 'Ab3_dE-gH1jK2mN4pQ6rSt')
})
