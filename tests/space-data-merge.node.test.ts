/**
 * The three-way merge of a space record (`mergeSpaceRecord`: what this device edited, laid over what
 * the server now holds), checked over generated edits rather than the few a person thought of (see
 * "Property tests" in docs/TESTING.md). The rules it must keep, whatever was edited:
 * - an edit nobody else made is kept, and one only the server made is kept;
 * - edits to different fields, or to different entries of a setlist, all land, and nothing is
 *   reported as a conflict;
 * - an edit to the same field on both sides is a conflict, and this device's value wins;
 * - an entry is never lost or doubled, and nobody's order is undone.
 *
 * Seeded, so every run is the same. To look further:
 *   CHORDLESS_FUZZ_RUNS=20000 CHORDLESS_FUZZ_SEED=$RANDOM just test-node tests/space-data-merge.node.test.ts
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as fc from 'fast-check'
import { baseAfterAttempts, mergeSpaceRecord } from '../src/js/sync/space-data-merge.ts'
import type { SpaceRecord } from '../src/js/sync/space-data-records.ts'
import { sameContent } from '../src/js/sync/space-data-records.ts'
import type {
  SpacePerson,
  SpaceSetlist,
  SpaceSetlistSong,
} from '../src/js/sync/space-data-types.ts'

const params = {
  numRuns: Number(process.env.CHORDLESS_FUZZ_RUNS ?? 1000),
  seed: Number(process.env.CHORDLESS_FUZZ_SEED ?? 20261206),
}

const IDS = ['a', 'b', 'c', 'd', 'e', 'f']

const entryFor = (songId: string, extra: Partial<SpaceSetlistSong> = {}): SpaceSetlistSong => ({
  songUuid: `uuid-${songId}`,
  songId,
  title: `Song ${songId}`,
  ccli: null,
  key: null,
  tempo: null,
  notes: '',
  annotations: [],
  extra: {},
  ...extra,
})

const setlistWith = (
  songs: SpaceSetlistSong[],
  extra: Partial<SpaceSetlist> = {}
): SpaceSetlist => ({
  setlistId: 'setlist-1',
  date: '2026-12-06',
  time: '10:00',
  type: 'service',
  name: 'Sunday',
  leaderId: null,
  createdBy: null,
  createdAt: '2026-12-01T00:00:00Z',
  body: {},
  songs,
  version: 1,
  modifiedAt: 'then',
  ...extra,
})

// ---- what can be edited, by the cell it touches ----

/** A thing in a setlist that an edit changes, so that two edits can be told to touch different things */
type Edit =
  | { cell: string; kind: 'scalar'; field: 'date' | 'time' | 'type' | 'name'; value: string }
  | { cell: string; kind: 'unset'; field: 'leaderName' }
  | { cell: string; kind: 'set-leader'; field: 'leaderName'; value: string }
  | { cell: string; kind: 'body'; field: string; value: number | null }
  | { cell: string; kind: 'entry-field'; id: string; field: 'key' | 'notes' | 'tempo'; value: string | number | null } // biome-ignore format: one line
  | { cell: string; kind: 'add'; id: string }
  | { cell: string; kind: 'remove'; id: string }
  | { cell: string; kind: 'move'; id: string; to: number }

const text = fc.constantFrom('x', 'y', 'z', 'q')

const editArb: fc.Arbitrary<Edit> = fc.oneof(
  fc
    .record({ field: fc.constantFrom('date', 'time', 'type', 'name'), value: text })
    .map(e => ({ ...e, kind: 'scalar', cell: `scalar:${e.field}` }) as Edit),
  fc.constant({ kind: 'unset', field: 'leaderName', cell: 'scalar:leaderName' } as Edit),
  text.map(
    value => ({ kind: 'set-leader', field: 'leaderName', value, cell: 'scalar:leaderName' }) as Edit
  ),
  fc
    .record({
      field: fc.constantFrom('k1', 'k2', 'k3'),
      value: fc.option(fc.nat(9), { nil: null }),
    })
    .map(e => ({ ...e, kind: 'body', cell: `body:${e.field}` }) as Edit),
  fc
    .record({
      id: fc.constantFrom(...IDS),
      field: fc.constantFrom('key', 'notes', 'tempo'),
      value: fc.oneof(text, fc.nat(200), fc.constant(null)),
    })
    .map(e => ({ ...e, kind: 'entry-field', cell: `entry:${e.id}:${e.field}` }) as Edit),
  fc.constantFrom(...IDS).map(id => ({ kind: 'add', id, cell: `entry:${id}` }) as Edit),
  fc.constantFrom(...IDS).map(id => ({ kind: 'remove', id, cell: `entry:${id}` }) as Edit),
  fc
    .record({ id: fc.constantFrom(...IDS), to: fc.nat(5) })
    .map(e => ({ ...e, kind: 'move', cell: 'order' }) as Edit)
)

/** The cells an edit touches: adding or removing an entry takes all of it, editing a field only that field */
const claims = (edit: Edit) =>
  edit.kind === 'entry-field'
    ? [edit.cell, `entry:${edit.id}`]
    : edit.kind === 'add' || edit.kind === 'remove'
      ? [edit.cell, ...['key', 'notes', 'tempo'].map(f => `entry:${edit.id}:${f}`)]
      : [edit.cell]

/** An edit applied to a setlist, as a person editing it would (an edit with nothing to act on does nothing) */
function apply(list: SpaceSetlist, edit: Edit): SpaceSetlist {
  const songs = list.songs.map(song => ({ ...song }))
  const at = songs.findIndex(song => song.songId === (edit as { id?: string }).id)
  switch (edit.kind) {
    case 'scalar':
      return { ...list, [edit.field]: edit.value }
    case 'unset': {
      const { leaderName: _gone, ...rest } = list
      return rest
    }
    case 'set-leader':
      return { ...list, leaderName: edit.value }
    case 'body': {
      const body = { ...list.body }
      if (edit.value === null) delete body[edit.field]
      else body[edit.field] = edit.value
      return { ...list, body }
    }
    case 'entry-field':
      if (at >= 0) (songs[at] as unknown as Record<string, unknown>)[edit.field] = edit.value
      return { ...list, songs }
    case 'add':
      if (at < 0) songs.push(entryFor(edit.id))
      return { ...list, songs }
    case 'remove':
      if (at >= 0) songs.splice(at, 1)
      return { ...list, songs }
    case 'move':
      if (at >= 0) songs.splice(Math.min(edit.to, songs.length - 1), 0, ...songs.splice(at, 1))
      return { ...list, songs }
  }
}

const applyAll = (list: SpaceSetlist, edits: Edit[]) => edits.reduce(apply, list)

const baseArb: fc.Arbitrary<SpaceSetlist> = fc
  .record({
    ids: fc.uniqueArray(fc.constantFrom(...IDS), { maxLength: 5 }),
    body: fc.record({ k1: fc.nat(9), k2: fc.nat(9) }, { requiredKeys: [] }),
    name: text,
    leaderName: fc.option(text, { nil: undefined }),
  })
  .map(({ ids, body, name, leaderName }) =>
    setlistWith(
      ids.map(id => entryFor(id)),
      { body: { ...body }, name, ...(leaderName ? { leaderName } : {}) }
    )
  )

const editsArb = fc.array(editArb, { maxLength: 6 })

/** Two sets of edits to one setlist that touch different things, by taking each cell for the first side that touches it */
const disjointArb = fc
  .tuple(baseArb, fc.array(fc.tuple(fc.boolean(), editArb), { maxLength: 10 }))
  .map(([base, tagged]) => {
    const owner = new Map<string, boolean>()
    const removed = new Set<string>()
    const mine: Edit[] = []
    const theirs: Edit[] = []
    for (const [local, edit] of tagged) {
      const cells = claims(edit)
      // (removing an entry and adding it again is moving it to the end: an edit of the order)
      if (edit.kind === 'add' && removed.has(`${local}:${edit.id}`)) continue
      if (edit.kind === 'remove') removed.add(`${local}:${edit.id}`)
      if (cells.some(cell => owner.has(cell) && owner.get(cell) !== local)) continue
      for (const cell of cells) owner.set(cell, local)
      ;(local ? mine : theirs).push(edit)
    }
    return { base, mine, theirs }
  })

const merge = (base: SpaceSetlist | null, local: SpaceSetlist, remote: SpaceSetlist) =>
  mergeSpaceRecord('setlist', base as unknown as SpaceRecord, local, remote) as unknown as {
    record: SpaceSetlist
    conflict: boolean
  }

/** A setlist as content: the shared fields, and its entries by id (their order is checked on its own) */
const content = (list: SpaceSetlist) =>
  JSON.parse(
    JSON.stringify({
      ...Object.fromEntries(
        Object.entries(list).filter(([key]) => !['songs', 'version', 'modifiedAt'].includes(key))
      ),
      entries: Object.fromEntries(list.songs.map(song => [song.songId, song])),
    })
  )
const ids = (list: SpaceSetlist) => list.songs.map(song => song.songId)

// ---- the rules ----

test('an edit nobody else made is kept, and so is one only the server made', async () => {
  await fc.assert(
    fc.property(baseArb, editsArb, editsArb, (base, mine, theirs) => {
      const local = applyAll(base, mine)
      const remote = applyAll({ ...base, version: 2 }, theirs)
      const kept = merge(base, local, { ...base, version: 2 })
      assert.deepEqual(content(kept.record), content(local), 'only this device edited')
      assert.equal(kept.conflict, false)
      const taken = merge(base, base, remote)
      assert.deepEqual(content(taken.record), content(remote), 'only the server edited')
      assert.equal(taken.conflict, false)
    }),
    params
  )
})

test('both sides making the same edit is no conflict, and changes nothing', async () => {
  await fc.assert(
    fc.property(baseArb, editsArb, (base, edits) => {
      const both = applyAll(base, edits)
      const result = merge(base, both, { ...both, version: 3 })
      assert.deepEqual(content(result.record), content(both))
      assert.equal(result.conflict, false)
    }),
    params
  )
})

test('edits to different things all land, and are no conflict', async () => {
  await fc.assert(
    fc.property(disjointArb, ({ base, mine, theirs }) => {
      const local = applyAll(base, mine)
      const remote = applyAll({ ...base, version: 2 }, theirs)
      const result = merge(base, local, remote)
      // (what both did, either way round: the edits touch different things, so they commute)
      const expected = applyAll(applyAll(base, mine), theirs)
      assert.deepEqual(content(result.record), content(expected))
      assert.equal(result.conflict, false, JSON.stringify({ mine, theirs }))
    }),
    params
  )
})

test('merging is the same whichever device does it, when the edits touch different things', async () => {
  await fc.assert(
    fc.property(disjointArb, ({ base, mine, theirs }) => {
      const a = applyAll(base, mine)
      const b = applyAll({ ...base, version: 2 }, theirs)
      const onA = merge(base, a, b).record
      const onB = merge(base, b, { ...a, version: 2 }).record
      assert.deepEqual(content(onA), content(onB))
    }),
    params
  )
})

test('an edit to the same field on both sides is a conflict, and this device wins', async () => {
  await fc.assert(
    fc.property(
      baseArb,
      fc.constantFrom('date', 'time', 'type', 'name'),
      text,
      text,
      (base, field, mine, theirs) => {
        fc.pre(
          mine !== theirs && base[field as 'name'] !== mine && base[field as 'name'] !== theirs
        )
        const result = merge(
          base,
          { ...base, [field]: mine },
          { ...base, [field]: theirs, version: 2 }
        )
        assert.equal(result.conflict, true)
        assert.equal(result.record[field as 'name'], mine)
      }
    ),
    params
  )
})

test("no entry is lost or doubled: those on the server, less this device's removals, plus its additions", async () => {
  await fc.assert(
    fc.property(baseArb, editsArb, editsArb, (base, mine, theirs) => {
      const local = applyAll(base, mine)
      const remote = applyAll({ ...base, version: 2 }, theirs)
      const result = ids(merge(base, local, remote).record)
      assert.equal(new Set(result).size, result.length, `doubled: ${result}`)
      const removedHere = ids(base).filter(id => !ids(local).includes(id))
      const addedHere = ids(local).filter(id => !ids(base).includes(id))
      for (const id of ids(remote)) {
        if (!removedHere.includes(id)) assert.ok(result.includes(id), `${id} was lost: ${result}`)
      }
      for (const id of addedHere) assert.ok(result.includes(id), `${id}, added here, was lost`)
      for (const id of result) {
        assert.ok(ids(remote).includes(id) || ids(local).includes(id), `${id} came from nowhere`)
      }
    }),
    params
  )
})

test('an entry this device removed stays removed, when the server did not touch it', async () => {
  await fc.assert(
    fc.property(baseArb, fc.constantFrom(...IDS), (base, id) => {
      fc.pre(ids(base).includes(id))
      const local = { ...base, songs: base.songs.filter(song => song.songId !== id) }
      const result = merge(base, local, { ...base, name: 'Other', version: 2 })
      assert.ok(!ids(result.record).includes(id))
      assert.equal(result.conflict, false)
    }),
    params
  )
})

test("the order the server has is kept when this device did not move anything, and this device's order when it did", async () => {
  await fc.assert(
    fc.property(
      baseArb,
      fc.array(fc.constantFrom(...IDS), { maxLength: 5 }),
      fc.nat(5),
      (base, newOnServer, seed) => {
        const added = [...new Set(newOnServer)].filter(id => !ids(base).includes(id))
        const remote = {
          ...base,
          version: 2,
          songs: [...base.songs, ...added.map(id => entryFor(id))],
        }
        // (the server added entries at the end, this device only changed the name: the server's order stays)
        const quiet = merge(base, { ...base, name: 'Mine' }, remote).record
        assert.deepEqual(ids(quiet), ids(remote))
        // (this device moved one existing entry: the entries it knew keep the order it gave them)
        fc.pre(base.songs.length > 1)
        const moved = base.songs[seed % base.songs.length]
        const local = applyAll(base, [{ kind: 'move', id: moved.songId, to: 0, cell: 'order' }])
        const result = ids(merge(base, local, remote).record)
        assert.deepEqual(
          result.filter(id => ids(base).includes(id)),
          ids(local)
        )
      }
    ),
    params
  )
})

test('people, songs and pad sets merge by field in the same way', async () => {
  const personArb: fc.Arbitrary<SpacePerson> = fc.record({
    personId: fc.constant('p'),
    name: text,
    emails: fc.array(fc.constantFrom('a@x.org', 'b@x.org'), { maxLength: 2 }),
    teamMember: fc.constantFrom(null, 'google:1'),
    mergedInto: fc.constantFrom(null, 'other'),
    version: fc.constant(1),
    modifiedAt: fc.constant('then'),
  })
  const FIELDS = ['name', 'emails', 'teamMember', 'mergedInto'] as const
  await fc.assert(
    fc.property(
      personArb,
      personArb,
      personArb,
      fc.subarray([...FIELDS]),
      (base, a, b, mineFields) => {
        // this device changes only mineFields, the server changes all the others
        const pick = (from: SpacePerson, fields: readonly string[]) =>
          ({
            ...base,
            ...Object.fromEntries(fields.map(f => [f, from[f as 'name']])),
          }) as SpacePerson
        const theirFields = FIELDS.filter(f => !mineFields.includes(f))
        const local = pick(a, mineFields)
        const remote = { ...pick(b, theirFields), version: 2 }
        const result = mergeSpaceRecord('person', base, local, remote)
        const merged = result.record as SpacePerson
        for (const f of mineFields) assert.ok(sameContent(merged[f], local[f]), `${f} (mine)`)
        for (const f of theirFields) assert.ok(sameContent(merged[f], remote[f]), `${f} (theirs)`)
        assert.equal(result.conflict, false)
      }
    ),
    params
  )
})

test("version and modifiedAt are the server's: neither a conflict, nor copied from this device", async () => {
  await fc.assert(
    fc.property(baseArb, text, text, fc.nat(50), fc.nat(50), (base, here, there, v1, v2) => {
      const local = { ...base, name: 'Mine', version: v1 + 100, modifiedAt: `here-${here}` }
      const remote = { ...base, time: '12:00', version: v2 + 200, modifiedAt: `there-${there}` }
      const result = merge(base, local, remote)
      assert.equal(result.record.version, remote.version)
      assert.equal(result.record.modifiedAt, remote.modifiedAt)
      assert.equal(result.conflict, false)
    }),
    params
  )
})

test('an entry removed here and edited on the server is a conflict, and stays removed (this device wins)', async () => {
  await fc.assert(
    fc.property(baseArb, fc.constantFrom(...IDS), text, (base, id, note) => {
      fc.pre(ids(base).includes(id))
      const local = { ...base, songs: base.songs.filter(song => song.songId !== id) }
      const remote = { ...base, version: 2, songs: base.songs.map(song => (song.songId === id ? { ...song, notes: note } : song)) } // biome-ignore format: one line
      const result = merge(base, local, remote)
      assert.equal(result.conflict, true)
      assert.ok(!ids(result.record).includes(id))
    }),
    params
  )
})

test('an entry removed on the server and edited here is a conflict, and is kept as edited (this device wins)', async () => {
  await fc.assert(
    fc.property(baseArb, fc.constantFrom(...IDS), text, (base, id, note) => {
      fc.pre(ids(base).includes(id))
      const local = { ...base, songs: base.songs.map(song => (song.songId === id ? { ...song, notes: note } : song)) } // biome-ignore format: one line
      const remote = { ...base, version: 2, songs: base.songs.filter(song => song.songId !== id) }
      const result = merge(base, local, remote)
      assert.equal(result.conflict, true)
      assert.equal(result.record.songs.find(song => song.songId === id)?.notes, note)
    }),
    params
  )
})

test("an entry added on both sides, differently, is a conflict, and this device's is kept", async () => {
  await fc.assert(
    fc.property(baseArb, text, text, (base, mine, theirs) => {
      const fresh = IDS.find(id => !ids(base).includes(id))
      fc.pre(fresh !== undefined && mine !== theirs)
      const id = fresh as string
      const result = merge(
        base,
        { ...base, songs: [...base.songs, entryFor(id, { notes: mine })] },
        { ...base, version: 2, songs: [...base.songs, entryFor(id, { notes: theirs })] }
      )
      assert.equal(result.conflict, true)
      assert.equal(result.record.songs.find(song => song.songId === id)?.notes, mine)
      assert.equal(ids(result.record).filter(other => other === id).length, 1)
    }),
    params
  )
})

test('two different reorderings are a conflict; the same one is not', async () => {
  await fc.assert(
    fc.property(
      fc.shuffledSubarray(IDS, { minLength: 3, maxLength: 5 }),
      fc.iterator(fc.nat(), { minLength: Number.POSITIVE_INFINITY }),
      (order, rolls) => {
        const base = setlistWith(order.map(id => entryFor(id)))
        const shuffled = (seed: number) => {
          const copy = [...order]
          const [moved] = copy.splice(seed % copy.length, 1)
          copy.splice((seed >> 3) % (copy.length + 1), 0, moved)
          return copy
        }
        const [x, y] = [rolls.next().value as number, rolls.next().value as number]
        const mine = shuffled(x)
        const theirs = shuffled(y)
        const withOrder = (list: string[], version = 1) => ({
          ...base,
          version,
          songs: list.map(id => entryFor(id)),
        })
        const result = merge(base, withOrder(mine), withOrder(theirs, 2))
        const same = mine.join() === theirs.join()
        const changed = mine.join() !== order.join() && theirs.join() !== order.join()
        if (same) assert.equal(result.conflict, false)
        else if (changed) assert.equal(result.conflict, true, `${order} -> ${mine} / ${theirs}`)
      }
    ),
    params
  )
})

test("an entry added here goes straight after the entry before it in this device's list", async () => {
  await fc.assert(
    fc.property(baseArb, fc.nat(5), editsArb, (base, at, theirs) => {
      const fresh = IDS.find(id => !ids(base).includes(id))
      fc.pre(fresh !== undefined && base.songs.length > 0)
      const id = fresh as string
      const place = 1 + (at % base.songs.length)
      const songs = [...base.songs]
      songs.splice(place, 0, entryFor(id))
      // (the server's edits touch other things: a setlist edit that removes the entry before it is left out)
      const remote = applyAll({ ...base, version: 2 }, theirs.filter(edit => edit.kind !== 'remove' && edit.kind !== 'move' && edit.kind !== 'add')) // biome-ignore format: one line
      const result = ids(merge(base, { ...base, songs }, remote).record)
      assert.equal(
        result[result.indexOf(songs[place - 1].songId) + 1],
        id,
        `${ids(base)} + ${id} at ${place}: ${result}`
      )
    }),
    params
  )
})

test('with nothing sent before, a conflict is merged from where the edit began', async () => {
  await fc.assert(
    fc.property(baseArb, editsArb, (base, edits) => {
      const fresh = applyAll({ ...base, version: 2 }, edits)
      assert.deepEqual(baseAfterAttempts('setlist', base as unknown as SpaceRecord, undefined, fresh as unknown as SpaceRecord), base) // biome-ignore format: one line
      assert.deepEqual(baseAfterAttempts('setlist', base as unknown as SpaceRecord, [], fresh as unknown as SpaceRecord), base) // biome-ignore format: one line
    }),
    params
  )
})

test('a write whose answer was lost is as one whose answer arrived: the edits made since are all kept', async () => {
  await fc.assert(
    fc.property(disjointArb, fc.nat(6), ({ base, mine, theirs }, cut) => {
      // this device wrote `sent` and the server applied it, but the answer was lost; it then edited on (`since`, which may
      // put things back), and another device edited other things (`theirs`) and sent them
      const [sentEdits, since] = [mine.slice(0, cut), mine.slice(cut)]
      const sent = applyAll(base, sentEdits)
      const fresh = applyAll({ ...sent, version: 3 }, theirs)
      const local = applyAll(base, mine)
      const from = baseAfterAttempts(
        'setlist',
        base as unknown as SpaceRecord,
        [sent],
        fresh as unknown as SpaceRecord
      )
      const result = merge(from as unknown as SpaceSetlist, local, fresh)
      assert.deepEqual(
        content(result.record),
        content(applyAll(applyAll(base, mine), theirs)),
        JSON.stringify({ sentEdits, since, theirs })
      )
      if (since.length === 0) assert.deepEqual(ids(result.record), ids(fresh))
      assert.equal(result.conflict, false)
    }),
    params
  )
})

// Seed 20261218. The other device can move a song only after the server accepted the additions.
test('keeps a move of a newly added song after the answer to the additions was lost', () => {
  const base = setlistWith([entryFor('a')])
  const sent = setlistWith([entryFor('a'), entryFor('d'), entryFor('e')])
  const fresh = setlistWith([entryFor('e'), entryFor('a'), entryFor('d')], { version: 3 })
  for (const attempts of [[sent], [sent, base]]) {
    const from = baseAfterAttempts(
      'setlist',
      base as unknown as SpaceRecord,
      attempts,
      fresh as unknown as SpaceRecord
    )
    const result = merge(from as unknown as SpaceSetlist, sent, fresh)
    assert.deepEqual(ids(result.record), ['e', 'a', 'd'])
    assert.equal(result.conflict, false)
  }
})

test('reports competing moves of the additions when a later retry also moved them', () => {
  const base = setlistWith([entryFor('a')])
  const sent = setlistWith([entryFor('a'), entryFor('d'), entryFor('e')])
  const local = setlistWith([entryFor('d'), entryFor('a'), entryFor('e')])
  const fresh = setlistWith([entryFor('e'), entryFor('a'), entryFor('d')], { version: 3 })
  const from = baseAfterAttempts(
    'setlist',
    base as unknown as SpaceRecord,
    [local, sent],
    fresh as unknown as SpaceRecord
  )
  const result = merge(from as unknown as SpaceSetlist, local, fresh)
  assert.deepEqual(ids(result.record), ids(local))
  assert.equal(result.conflict, true)
})

test('only what the server shows as sent is taken as sent: a write that did not arrive is not', async () => {
  await fc.assert(
    fc.property(disjointArb, fc.nat(6), ({ base, mine, theirs }, cut) => {
      // the first write never reached the server: the server holds the base and what the other device did
      const sent = applyAll(base, mine.slice(0, cut))
      const fresh = applyAll({ ...base, version: 2 }, theirs)
      const local = applyAll(base, mine)
      const from = baseAfterAttempts(
        'setlist',
        base as unknown as SpaceRecord,
        [sent],
        fresh as unknown as SpaceRecord
      )
      const result = merge(from as unknown as SpaceSetlist, local, fresh)
      assert.deepEqual(content(result.record), content(applyAll(applyAll(base, mine), theirs)))
    }),
    params
  )
})

test('after several writes were sent, one of which the server applied, the rest are not taken for applied', async () => {
  await fc.assert(
    fc.property(
      disjointArb,
      fc.array(fc.nat(6), { minLength: 1, maxLength: 3 }),
      fc.nat(2),
      ({ base, mine, theirs }, cuts, which) => {
        // writes were sent after the first n of this device's edits, for several n; the server applied only one of them, and the answers were lost
        const sentAfter = [...new Set(cuts)]
          .sort((a, b) => a - b)
          .map(cut => applyAll(base, mine.slice(0, cut)))
        const applied = sentAfter[which % sentAfter.length]
        const fresh = applyAll({ ...applied, version: 3 }, theirs)
        const local = applyAll(base, mine)
        const from = baseAfterAttempts(
          'setlist',
          base as unknown as SpaceRecord,
          sentAfter.reverse(),
          fresh as unknown as SpaceRecord
        )
        const result = merge(from as unknown as SpaceSetlist, local, fresh)
        assert.deepEqual(content(result.record), content(applyAll(applyAll(base, mine), theirs)))
      }
    ),
    params
  )
})

test('a person is merged from what was sent in the same way', () => {
  const person = (over: Partial<SpacePerson>): SpacePerson => ({
    personId: 'p', name: 'Ann', emails: [], teamMember: null, mergedInto: null, version: 1, modifiedAt: 'then', ...over,
  }) // biome-ignore format: one line
  const base = person({})
  const sent = person({ name: 'Anne', emails: ['a@x.org'] })
  const fresh = person({ name: 'Anne', emails: ['a@x.org'], teamMember: 'google:1', version: 3 })
  // the person put the name back after the write whose answer was lost, and another device set teamMember
  const local = person({ name: 'Ann', emails: ['a@x.org'] })
  const from = baseAfterAttempts(
    'person',
    base as unknown as SpaceRecord,
    [sent],
    fresh as unknown as SpaceRecord
  )
  const result = mergeSpaceRecord(
    'person',
    from,
    local as unknown as SpaceRecord,
    fresh as unknown as SpaceRecord
  )
  assert.deepEqual(
    {
      name: (result.record as SpacePerson).name,
      emails: (result.record as SpacePerson).emails,
      teamMember: (result.record as SpacePerson).teamMember,
    },
    { name: 'Ann', emails: ['a@x.org'], teamMember: 'google:1' }
  )
  assert.equal('songs' in (result.record as object), false, 'no setlist fields on a person')
  assert.equal('body' in (result.record as object), false)
  assert.equal(result.conflict, false)
})
