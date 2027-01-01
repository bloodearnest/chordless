/**
 * What a section's controls do (src/js/chart/section-rules.ts), from any state a section can be in, one kept by an older build among them.
 * Properties, seeded (docs/TESTING.md, "Property tests"). To look further:
 *   CHORDLESS_FUZZ_RUNS=20000 CHORDLESS_FUZZ_SEED=$RANDOM just test-node tests/section-rules.node.test.ts
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as fc from 'fast-check'
import { afterAction, asSongShown, type SectionFacts } from '../src/js/chart/section-rules.ts'
import type { HideMode, SectionState } from '../src/js/data-types.ts'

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

test('showing a section in any way has it seen, open, and as was asked, whatever it was', async () => {
  await fc.assert(
    fc.property(stateArb, showArb, factsArb, (state, action, facts) => {
      const next = afterAction(state, action, facts)
      assert.equal(isOut(next, facts), false)
      assert.equal(isFolded(next), false)
      assert.equal(next.hideMode, SHOWS[action])
    }),
    params
  )
})

test('showing none of it has it out of sight, and showing it again is as if it never was', async () => {
  await fc.assert(
    fc.property(stateArb, showArb, factsArb, (state, action, facts) => {
      const none = afterAction(state, 'show-none', facts)
      assert.equal(isOut(none, facts), true)
      assert.deepEqual(afterAction(none, action, facts), afterAction(state, action, facts))
    }),
    params
  )
})

test('hiding one that is not sung is no choice of the person’s: it is seen once it is sung', async () => {
  await fc.assert(
    fc.property(stateArb, showArb, factsArb, (state, action, facts) => {
      const shown = afterAction(state, action, { ...facts, notSung: true })
      const none = afterAction(shown, 'show-none', { ...facts, notSung: true })
      assert.equal(isOut(none, { ...facts, notSung: false }), false)
    }),
    params
  )
})

test('folding turns over whether it is open, each time, hides nothing, and forgets nothing of how it was shown', async () => {
  await fc.assert(
    fc.property(stateArb, factsArb, (state, facts) => {
      const once = afterAction(state, 'collapse', facts)
      const twice = afterAction(once, 'collapse', facts)
      assert.equal(isFolded(once), !isFolded(state))
      assert.equal(isFolded(twice), isFolded(state))
      for (const next of [once, twice]) assert.equal(isOut(next, facts), isOut(state, facts))
      // (one that folded itself was never shown in a way to go back to)
      if (state.hideMode !== 'collapse') assert.equal(twice.hideMode, state.hideMode)
      else assert.equal((isFolded(once) ? twice : once).hideMode, facts.openMode)
    }),
    params
  )
})

test('changes nothing for an action that is not one, and never the state it was given', async () => {
  await fc.assert(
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

const SONG_SHOWN = { lyrics: 'chords', chords: 'lyrics', both: 'none' } as const
const songShownArb = fc.constantFrom(...(Object.keys(SONG_SHOWN) as (keyof typeof SONG_SHOWN)[]))
const hasArb = fc.constantFrom('lyrics' as const, 'chords' as const, 'none' as const)

test('showing the whole song one way folds and opens nothing with words and chords, and is what a folded one opens to', async () => {
  await fc.assert(
    fc.property(
      stateArb,
      fc.array(songShownArb, { minLength: 1 }),
      factsArb,
      (start, ways, facts) => {
        const state = { ...start, isHidden: false }
        const next = ways.reduce((was, shown) => asSongShown(was, shown, 'none'), state)
        assert.equal(isFolded(next), isFolded(state))
        const open = isFolded(next) ? afterAction(next, 'collapse', facts) : next
        assert.equal(isFolded(open), false)
        assert.equal(open.hideMode, SONG_SHOWN[ways.at(-1) as keyof typeof SONG_SHOWN])
      }
    ),
    params
  )
})

test('an instrumental is folded for the lyrics and open to its chords for the others, but one a person folded stays so', async () => {
  await fc.assert(
    fc.property(
      stateArb,
      fc.array(songShownArb, { minLength: 1 }),
      factsArb,
      (start, ways, facts) => {
        const last = ways.at(-1)
        const after = (from: SectionState) =>
          ways.reduce((was, shown) => asSongShown(was, shown, 'lyrics'), from)
        const open: SectionState = {
          ...start,
          hideMode: 'lyrics',
          isCollapsed: false,
          isHidden: false,
        }
        assert.equal(isFolded(after(open)), last === 'lyrics')
        if (last !== 'lyrics') assert.equal(after(open).hideMode, 'lyrics')
        const folded = afterAction(open, 'collapse', facts)
        assert.deepEqual(after(folded), folded)
      }
    ),
    params
  )
})

test('showing the whole song one way leaves what is hidden, and what has only words, and doing it again changes nothing', async () => {
  await fc.assert(
    fc.property(stateArb, songShownArb, hasArb, (state, shown, has) => {
      const once = asSongShown(Object.freeze(state), shown, has)
      if (state.isHidden || has === 'chords') assert.equal(once, state)
      assert.equal(once.isHidden, state.isHidden)
      assert.equal(once.showsNotSung, state.showsNotSung)
      assert.deepEqual(asSongShown(once, shown, has), once)
    }),
    params
  )
})
