/**
 * Annotations that arrive from outside (src/js/annotations/validate.ts): the well formed text ones are kept, the
 * rest left out, and a drawing never gets in. Whatever arrives, what is kept can be drawn: properties, seeded
 * (docs/TESTING.md, "Property tests"). To look further:
 *   CHORDLESS_FUZZ_RUNS=20000 CHORDLESS_FUZZ_SEED=$RANDOM just test-node tests/annotation-validate.node.test.ts
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as fc from 'fast-check'
import { healSources } from '../src/js/annotations/heal.ts'
import { annotationsBySection } from '../src/js/annotations/shown.ts'
import {
  allAnnotations,
  hasSongAnnotation,
  putAnnotation,
  removeAnnotation,
  sharedAnnotations,
  withAnnotations,
} from '../src/js/annotations/store.ts'
import { isAnnotation, readSharedAnnotations } from '../src/js/annotations/validate.ts'
import type {
  ChartAnnotation,
  ChartSection,
  Setlist,
  SharedChartAnnotation,
} from '../src/js/data-types.ts'
import { describeSetlistChange } from '../src/js/sync/setlist-diff.ts'
import { makeEntry, makeSetlist } from './builders.ts'

const text = (id: string, anchor: unknown, extra: object = {}) => ({
  id,
  anchor,
  body: { kind: 'text', text: id },
  modified: '2026-11-01T00:00:00Z',
  ...extra,
})

test('anything that is not a list is no annotations', () => {
  for (const value of [undefined, null, 'x', 5, {}])
    assert.deepEqual(readSharedAnnotations(value), [])
})

test('keeps annotations of every kind of anchor, and who made them', () => {
  const read = readSharedAnnotations([
    text('a', { kind: 'song' }),
    text('b', { kind: 'section', label: null, nth: 0 }, { createdBy: 'ann' }),
    text('c', {
      kind: 'text',
      label: 'Verse',
      nth: 1,
      line: 2,
      offset: 3,
      before: 'x',
      after: 'y',
    }),
  ])
  assert.deepEqual(
    read.map(annotation => [annotation.id, annotation.anchor.kind, annotation.createdBy]),
    [
      ['a', 'song', undefined],
      ['b', 'section', 'ann'],
      ['c', 'text', undefined],
    ]
  )
  assert.equal(
    readSharedAnnotations([{ ...text('a', { kind: 'song' }), modified: 5 }])[0]?.modified,
    ''
  )
})

test('leaves out what is not well formed', () => {
  const bad = [
    'junk',
    null,
    text('', { kind: 'song' }),
    text('anchor-missing', undefined),
    text('anchor-unknown', { kind: 'elsewhere' }),
    text('section-no-nth', { kind: 'section', label: 'x' }),
    text('section-bad-nth', { kind: 'section', label: 'x', nth: -1 }),
    text('label-not-text', { kind: 'section', label: 3, nth: 0 }),
    text('text-incomplete', { kind: 'text', label: null, nth: 0, line: 0, offset: 0, before: '' }),
    { id: 'drawing', anchor: { kind: 'song' }, body: { kind: 'ink', strokes: [], w: 1, h: 1 } },
    { id: 'no-body', anchor: { kind: 'song' } },
    { id: 'no-words', anchor: { kind: 'song' }, body: { kind: 'text' } },
  ]
  assert.deepEqual(readSharedAnnotations(bad), [])
})

test('keeps the snapshot of an anchor, cut short, and leaves out what is not text', () => {
  const long = 'x'.repeat(500)
  const [read] = readSharedAnnotations([
    text('a', {
      kind: 'text',
      label: 'Verse',
      nth: 0,
      line: 1,
      offset: 2,
      before: 'a',
      after: 'b',
      lineText: long,
      prevLine: 'above',
      nextLine: 7,
      occ: 2,
      sectionHead: 'first line',
    }),
  ])
  const anchor = read?.anchor as Record<string, unknown>
  assert.equal((anchor.lineText as string).length, 200)
  assert.equal(anchor.prevLine, 'above')
  assert.equal('nextLine' in anchor, false)
  assert.equal(anchor.occ, 2)
  assert.equal(anchor.sectionHead, 'first line')
  const [section] = readSharedAnnotations([
    text('b', { kind: 'section', label: null, nth: 0, sectionHead: 'head' }),
  ])
  assert.equal(((section?.anchor ?? {}) as Record<string, unknown>).sectionHead, 'head')
})

const params = {
  numRuns: Number(process.env.CHORDLESS_FUZZ_RUNS ?? 1000),
  seed: Number(process.env.CHORDLESS_FUZZ_SEED ?? 20261227),
}

const words = fc.constantFrom('', 'Amazing grace', 'how sweet the sound', 'sound')
const label = fc.constantFrom(null, 'Verse', 'Chorus')
const count = fc.nat(4)
const anchorArb = fc.oneof(
  fc.record({ kind: fc.constant('song') }),
  fc.record(
    { kind: fc.constant('section'), label, nth: count, sectionHead: words },
    { requiredKeys: ['kind', 'label', 'nth'] }
  ),
  fc.record(
    {
      kind: fc.constant('bar'),
      label,
      nth: count,
      bar: fc.integer({ min: -1, max: 9 }),
      sectionHead: words,
    },
    { requiredKeys: ['kind', 'label', 'nth', 'bar'] }
  ),
  fc.record(
    {
      kind: fc.constant('text'),
      label,
      nth: count,
      line: count,
      offset: fc.nat(40),
      before: words,
      after: words,
      lineText: words,
      prevLine: words,
      nextLine: words,
      occ: count,
      sectionHead: words,
    },
    { requiredKeys: ['kind', 'label', 'nth', 'line', 'offset', 'before', 'after'] }
  )
)
const wellFormedArb = fc.record(
  {
    id: fc.string({ minLength: 1 }),
    anchor: anchorArb,
    body: fc.record({ kind: fc.constant('text'), text: fc.string() }),
    createdBy: fc.string(),
    modified: fc.string(),
  },
  { requiredKeys: ['id', 'anchor', 'body', 'modified'] }
)

/** What another version of the app, or anything else, could send: a well formed one with a part of it gone or something else */
const damagedArb = fc
  .tuple(
    wellFormedArb,
    fc.constantFrom('id', 'anchor', 'body', 'modified', 'anchor.kind', 'anchor.nth', 'anchor.lineText', 'body.kind', 'body.text'), // biome-ignore format: one line
    fc.oneof(fc.constant(undefined), fc.jsonValue())
  )
  .map(([annotation, path, value]) => {
    const copy = structuredClone(annotation) as Record<string, unknown>
    const [outer, inner] = path.split('.') as [string, string?]
    if (inner) (copy[outer] as Record<string, unknown>)[inner] = value
    else copy[outer] = value
    return copy
  })

const sectionsArb: fc.Arbitrary<ChartSection[]> = fc.array(
  fc.record({
    type: fc.constant('section' as const),
    label,
    lines: fc.array(
      words.map(lyrics => ({ segments: [{ chord: 'G', lyrics }] })),
      { maxLength: 3 }
    ),
  }),
  { maxLength: 4 }
)

test('a well formed annotation is kept as it is, and reading what was kept changes nothing', async () => {
  await fc.assert(
    fc.property(fc.array(wellFormedArb), annotations => {
      const read = readSharedAnnotations(annotations)
      assert.deepEqual(JSON.parse(JSON.stringify(read)), JSON.parse(JSON.stringify(annotations)))
      assert.deepEqual(readSharedAnnotations(read), read)
    }),
    params
  )
})

test('whatever arrives, what is kept can be placed on any chart, drawn and healed, each once', async () => {
  const anything = fc.oneof(damagedArb, wellFormedArb, fc.jsonValue())
  await fc.assert(
    fc.property(fc.oneof(fc.array(anything), fc.jsonValue()), sectionsArb, (value, sections) => {
      // (an id is given to one annotation: two with the same are not what is asked about here)
      const read = [...new Map(readSharedAnnotations(value).map(a => [a.id, a])).values()]
      const sources = { shared: read, private: [] }
      const shown = annotationsBySection(sections, sources)
      const drawn = [
        ...shown.song,
        ...shown.sections.flatMap(({ title, lines, bars }) => [
          ...title,
          ...[...lines, ...bars].map(({ annotation }) => annotation),
        ]),
      ]
      assert.deepEqual(drawn.map(({ id }) => id).sort(), read.map(({ id }) => id).sort())
      assert.doesNotThrow(() => healSources(sections, sources, ['shared']))
    }),
    params
  )
})

test('an annotation of a kind this version does not know is one, and one with a part missing or something else is not', () => {
  const song = { kind: 'song' }
  for (const newer of [
    text('a', { kind: 'phrase', phrase: 4 }),
    { id: 'a', anchor: song, body: { kind: 'picture', of: 'a hand' } },
    { id: 'a', anchor: song, body: { kind: 'ink', strokes: [], w: 1, h: 1 } },
  ])
    assert.equal(isAnnotation(newer), true)
  for (const broken of [
    null,
    'x',
    text('', song),
    { ...text('a', song), id: 5 },
    text('a', undefined),
    text('a', {}),
    text('a', { kind: 'section', label: 'x' }),
    text('a', { kind: 'bar', label: 'x', nth: 0 }),
    text('a', { kind: 'bar', label: 'x', nth: 0, bar: 1.5 }),
    text('a', { kind: 'section', label: 'x', nth: 0, sectionHead: 5 }),
    { id: 'a', anchor: song },
    { id: 'a', anchor: song, body: {} },
    { id: 'a', anchor: song, body: { kind: 'text' } },
  ])
    assert.equal(isAnnotation(broken), false, JSON.stringify(broken))
})

test('the place of a kind this version does not know is shown as gone, with its text, and what is kept is left alone', () => {
  const newer = text('a', { kind: 'phrase', phrase: 4 }) as unknown as SharedChartAnnotation
  // (a section with no label is not taken for it)
  const sections: ChartSection[] = [{ type: 'section', label: null, lines: [] }]
  const sources = { shared: [newer], private: [] }
  const { song } = annotationsBySection(sections, sources)
  assert.deepEqual(song, [{ id: 'a', text: 'a', shared: true, orphan: true }])
  assert.equal(healSources(sections, sources, ['shared']), null)
})

/** A setlist's list as any version of the app, or a bug in one, could have written it */
const listArb = fc.array(fc.oneof(damagedArb, wellFormedArb, fc.jsonValue()), { maxLength: 6 })
const unreadable = (list: unknown[]) => list.filter(each => !isAnnotation(each))

test('whatever is in a setlist, the rest of it is drawn, and edited, and what cannot be read stays as it came', async () => {
  const mine = { id: 'mine', anchor: { kind: 'song' }, body: { kind: 'text', text: 'Slowly' }, modified: '' } as const // biome-ignore format: one line
  await fc.assert(
    fc.property(listArb, listArb, sectionsArb, (shared, own, sections) => {
      const sources = {
        shared: [...shared, mine] as SharedChartAnnotation[],
        private: own as ChartAnnotation[],
      }
      const before = JSON.stringify(sources)
      const { song } = annotationsBySection(sections, sources)
      assert.ok(song.some(each => each.text === 'Slowly'))
      assert.equal(hasSongAnnotation(sources), true)
      const [first] = allAnnotations(sources)
      const { id } = (first as { annotation: ChartAnnotation }).annotation
      for (const after of [
        healSources(sections, sources, ['shared', 'private']) ?? sources,
        putAnnotation(sources, { ...mine, body: { kind: 'text', text: 'Faster' } }, 'shared'),
        putAnnotation(sources, mine, 'private'),
        removeAnnotation(sources, 'mine'),
        removeAnnotation(sources, id),
      ]) {
        assert.deepEqual(unreadable(after.shared), unreadable(shared))
        assert.deepEqual(unreadable(after.private), unreadable(own))
        const entry = makeEntry({ notes: 'From the email' })
        withAnnotations(entry, after.shared)
        assert.deepEqual(unreadable(entry.annotations ?? []), unreadable(shared))
      }
      assert.equal(JSON.stringify(sources), before)
    }),
    params
  )
})

test('two setlists are compared, and a note read beside the annotations, whatever is among them', async () => {
  const holding = (annotations: unknown[]): Setlist =>
    makeSetlist({ songs: [makeEntry({ annotations: annotations as SharedChartAnnotation[] })] })
  await fc.assert(
    fc.property(listArb, listArb, (one, other) => {
      const title = () => 'Song'
      assert.deepEqual(describeSetlistChange(holding(one), holding(one), title), [])
      assert.doesNotThrow(() => describeSetlistChange(holding(one), holding(other), title))
      const annotations = one as SharedChartAnnotation[]
      const read = sharedAnnotations({ notes: 'From the email', annotations })
      assert.deepEqual(read.slice(-one.length || read.length), one)
    }),
    params
  )
})
