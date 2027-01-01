/**
 * What a space's sync goes by (space-sync-rules.ts): what of a space syncs, in every case, and which spaces have edits that are not sent, as a
 * model with edits and overlapping syncs in any order.
 *
 * Seeded, so every run is the same. To look further:
 *   CHORDLESS_FUZZ_RUNS=20000 CHORDLESS_FUZZ_SEED=$RANDOM just test-node tests/space-sync-rules.node.test.ts
 */
import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import * as fc from 'fast-check'
import type { Space } from '../src/js/data-types.ts'
import { UnsentEdits, whatSyncs } from '../src/js/sync/space-sync-rules.ts'

const params = {
  numRuns: Number(process.env.CHORDLESS_FUZZ_RUNS ?? 1000),
  seed: Number(process.env.CHORDLESS_FUZZ_SEED ?? 20261229),
}

describe('what of a space syncs', () => {
  const server = { libraryId: 'mine', movedAt: '2026-12-01T00:00:00.000Z' }
  const team = (churchId?: string) =>
    ({ id: 'team-1', role: 'writer', ...(churchId ? { churchId } : {}) }) as Space['team']

  test('is nothing where it is on this device alone', () => {
    assert.equal(whatSyncs({ id: 'here' }), null)
  })

  test('is a person’s own setlists, under the space’s id, once it is on the server', () => {
    assert.deepEqual(whatSyncs({ id: 'here', server }), {
      as: 'personal',
      teamId: 'here',
      kinds: { readKinds: ['setlist'], writeKinds: ['setlist'] },
    })
  })

  test('is a church team’s setlists, and its people, who are read and never written', () => {
    assert.deepEqual(whatSyncs({ id: 'here', team: team('c1') }), {
      as: 'church',
      teamId: 'team-1',
      kinds: { readKinds: ['setlist', 'person'], writeKinds: ['setlist'] },
    })
  })

  test('is nothing of a team of no church, from before every team was one’s', () => {
    assert.equal(whatSyncs({ id: 'here', team: team() }), null)
    assert.equal(whatSyncs({ id: 'here', team: team(), server }), null)
  })
})

describe('which spaces have edits that are not sent', () => {
  /** A sync starts, reads what is waiting, and is done: other things happen in between. The number says which of those running */
  type Step =
    | { do: 'edit'; space: string }
    | { do: 'start'; space: string }
    | { do: 'read'; sync: number }
    | { do: 'done'; sync: number }
  const space = fc.constantFrom('a', 'b')
  const steps: fc.Arbitrary<Step[]> = fc.array(
    fc.oneof(
      fc.record({ do: fc.constant('edit' as const), space }),
      fc.record({ do: fc.constant('start' as const), space }),
      fc.record({ do: fc.constant('read' as const), sync: fc.nat(3) }),
      fc.record({ do: fc.constant('done' as const), sync: fc.nat(3) })
    ),
    { maxLength: 30 }
  )

  /** Run the steps over the real thing, and over a queue for each space, which a sync empties when it reads it, but for what is `refused` */
  function run(all: Step[], refused = false) {
    const unsent = new UnsentEdits()
    const queue = new Map([
      ['a', 0],
      ['b', 0],
    ])
    const running: { space: string; latest: number | undefined; left?: number }[] = []
    const finish = (at: number) => {
      const [sync] = running.splice(at, 1)
      unsent.synced(sync.space, sync.latest, (sync.left ?? read(sync)) > 0)
    }
    const read = (sync: (typeof running)[number]) => {
      if (!refused) queue.set(sync.space, 0)
      sync.left = queue.get(sync.space) as number
      return sync.left
    }
    const check = () => {
      for (const [id, edits] of queue)
        if (edits) assert.ok(unsent.has(id), `${id} has ${edits} edits that nobody knows of`)
      assert.equal(unsent.any, unsent.spaces().length > 0)
      for (const id of queue.keys()) assert.equal(unsent.has(id), unsent.spaces().includes(id))
    }
    for (const step of all) {
      if (step.do === 'edit') {
        queue.set(step.space, (queue.get(step.space) as number) + 1)
        unsent.queued(step.space)
      } else if (step.do === 'start')
        running.push({ space: step.space, latest: unsent.latest(step.space) })
      else if (running[step.sync]) {
        if (step.do === 'read') read(running[step.sync])
        else finish(step.sync)
      }
      check()
    }
    while (running.length) finish(0)
    check()
    return { unsent, queue }
  }

  test('an edit is never forgotten before it is sent, however the syncs overlap', async () => {
    await fc.assert(
      fc.property(steps, all => void run(all)),
      params
    )
  })

  test('nor one the server refuses, which waits', async () => {
    await fc.assert(
      fc.property(steps, all => void run(all, true)),
      params
    )
  })

  test('and none is said to be waiting once a sync that began after the last edit has sent them all', async () => {
    await fc.assert(
      fc.property(steps, all => {
        const { unsent } = run([...all])
        for (const id of unsent.spaces()) unsent.synced(id, unsent.latest(id), false)
        assert.equal(unsent.any, false)
      }),
      params
    )
  })

  test('one that was queued before this page was opened is known of once a sync finds it', () => {
    const unsent = new UnsentEdits()
    unsent.synced('a', unsent.latest('a'), true)
    assert.deepEqual(unsent.spaces(), ['a'])
    // (and one that was known of stays the same edit)
    const latest = unsent.latest('a')
    unsent.synced('a', latest, true)
    assert.equal(unsent.latest('a'), latest)
  })
})
