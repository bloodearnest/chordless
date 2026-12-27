/**
 * What a section's controls do (src/js/section-rules.ts), from any state a section can be in, one kept by an older build among them.
 * Properties, seeded (docs/TESTING.md, "Property tests"). To look further:
 *   CHORDLESS_FUZZ_RUNS=20000 CHORDLESS_FUZZ_SEED=$RANDOM just test-node tests/section-rules.node.test.ts
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import fc from 'fast-check'
import type { HideMode, SectionState } from '../src/js/data-types.ts'
import { afterAction, type SectionFacts } from '../src/js/section-rules.ts'

const params = {
  numRuns: Number(process.env.CHORDLESS_FUZZ_RUNS ?? 1000),
  seed: Number(process.env.CHORDLESS_FUZZ_SEED ?? 20261227),
}

const stateArb: fc.Arbitrary<SectionState> = fc.record(
  {
    hideMode: fc.constantFrom<HideMode>('none', 'chords', 'lyrics', 'melody', 'collapse', 'hide'),
    isCollapsed: fc.boolean(),
    isHidden: fc.boolean(),
    showsNotSung: fc.constant(true),
  },
  { requiredKeys: ['hideMode', 'isCollapsed', 'isHidden'] }
)
const factsArb: fc.Arbitrary<SectionFacts> = fc.record({
  openMode: fc.constantFrom<HideMode>('none', 'lyrics'),
  notSung: fc.boolean(),
})
const SHOWS = { 'show-all': 'none', 'show-lyrics': 'chords', 'show-chords': 'lyrics', 'show-melody': 'melody' } // biome-ignore format: one line
const showArb = fc.constantFrom(...(Object.keys(SHOWS) as (keyof typeof SHOWS)[]))

/** Whether a section is out of sight: hidden by the person, or not sung and not shown by them */
const isOut = (state: SectionState, { notSung }: SectionFacts) =>
  state.isHidden || Boolean(notSung && !state.showsNotSung)

/** Whether it is drawn folded, as song-section has it (`_shouldDetailsBeOpen`): not asked of the rules, which are what is tested */
const isFolded = ({ isCollapsed, hideMode }: SectionState) => isCollapsed || hideMode === 'collapse'

test('showing a section in any way has it seen, open, and as was asked, whatever it was', () => {
  fc.assert(
    fc.property(stateArb, showArb, factsArb, (state, action, facts) => {
      const next = afterAction(state, action, facts)
      assert.equal(isOut(next, facts), false)
      assert.equal(isFolded(next), false)
      assert.equal(next.hideMode, SHOWS[action])
    }),
    params
  )
})

test('showing none of it has it out of sight, and showing it again is as if it never was', () => {
  fc.assert(
    fc.property(stateArb, showArb, factsArb, (state, action, facts) => {
      const none = afterAction(state, 'show-none', facts)
      assert.equal(isOut(none, facts), true)
      assert.deepEqual(afterAction(none, action, facts), afterAction(state, action, facts))
    }),
    params
  )
})

test('hiding one that is not sung is no choice of the person’s: it is seen once it is sung', () => {
  fc.assert(
    fc.property(stateArb, showArb, factsArb, (state, action, facts) => {
      const shown = afterAction(state, action, { ...facts, notSung: true })
      const none = afterAction(shown, 'show-none', { ...facts, notSung: true })
      assert.equal(isOut(none, { ...facts, notSung: false }), false)
    }),
    params
  )
})

test('folding turns over whether it is open, each time, and hides nothing', () => {
  fc.assert(
    fc.property(stateArb, factsArb, (state, facts) => {
      const once = afterAction(state, 'collapse', facts)
      const twice = afterAction(once, 'collapse', facts)
      assert.equal(isFolded(once), !isFolded(state))
      assert.equal(isFolded(twice), isFolded(state))
      for (const next of [once, twice]) assert.equal(isOut(next, facts), isOut(state, facts))
      if (!isFolded(once)) assert.equal(once.hideMode, facts.openMode)
    }),
    params
  )
})

test('changes nothing for an action that is not one, and never the state it was given', () => {
  fc.assert(
    fc.property(stateArb, fc.string(), factsArb, (state, action, facts) => {
      const before = JSON.stringify(state)
      assert.equal(afterAction(state, `not-${action}`, facts), state)
      for (const known of [...Object.keys(SHOWS), 'show-none', 'collapse'])
        afterAction(Object.freeze(state), known, facts)
      assert.equal(JSON.stringify(state), before)
    }),
    params
  )
})
