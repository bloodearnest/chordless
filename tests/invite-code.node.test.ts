import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  isShortInviteCode,
  newShortCode,
  normalizeInviteCode,
  SHORT_CODE_LENGTH,
  showInviteCode,
} from '../src/js/invite-code.ts'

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
  for (const typed of ['KXR7M2QD', 'kxr7m2qd', 'KXR7-M2QD', ' kxr7 m2qd ', 'kxr7-m2qd\n'])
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
