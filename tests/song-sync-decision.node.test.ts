/**
 * What a sync does with a song that a device and its library both have (song-sync-decision.ts), checked in three ways:
 * - **Every case**: the hashes matter only by which are equal, so all the ways there are can be listed, and each rule is held to in all of
 *   them. The rules are about edits: one is never written over by anybody who did not know of it, and nobody is asked to choose for no reason.
 * - **Properties** of generated hashes: the decision does not depend on what a hash is, and is the mirror of the other side's.
 * - **A model**: devices and a library, with random edits, syncs, and requests and answers that are lost, doing what is decided.
 *
 * Seeded, so every run is the same. To look further:
 *   CHORDLESS_FUZZ_RUNS=20000 CHORDLESS_FUZZ_SEED=$RANDOM just test-node tests/song-sync-decision.node.test.ts
 */
import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import * as fc from 'fast-check'
import {
  type Agreed,
  agreedByUpload,
  type ComparedSong,
  decideDeletion,
  decideSong,
  type SongDecision,
  whatToTrust,
} from '../src/js/sync/song-sync-decision.ts'

const params = {
  numRuns: Number(process.env.CHORDLESS_FUZZ_RUNS ?? 1000),
  seed: Number(process.env.CHORDLESS_FUZZ_SEED ?? 20261228),
}

/**
 * Every case of three hashes, by which of them are equal: here is always `a`, there is that or another, and what was agreed is either, or a
 * third, or not known
 */
const PARTS = ['a', 'b'].flatMap(there =>
  [...new Set(['a', there, 'c', null])].map(agreed => ({ here: 'a', there, agreed }))
)
const BOOLEANS = [true, false]

/** Every case of a song. Details may be kept though their hashes differ (they were hashed another way), but not where nothing was agreed */
const CASES: ComparedSong[] = PARTS.flatMap(chart =>
  PARTS.flatMap(details =>
    BOOLEANS.flatMap(hereByOldHash =>
      BOOLEANS.map(thereByOldHash => ({
        chart: { here: chart.here, there: chart.there },
        details: {
          here: details.here,
          there: details.there,
          hereKept: details.agreed !== null && (details.here === details.agreed || hereByOldHash),
          thereKept:
            details.agreed !== null && (details.there === details.agreed || thereByOldHash),
        },
        agreed: { chart: chart.agreed, details: details.agreed },
      }))
    )
  )
)

/** What is known of each part of a song: whether the two have it the same, and who has changed it since they agreed */
function about({ chart, details, agreed }: ComparedSong) {
  return {
    sameChart: chart.here === chart.there,
    sameDetails: details.here === details.there,
    chartEditedHere: chart.here !== agreed.chart,
    chartEditedThere: chart.there !== agreed.chart,
    detailsEditedHere: !details.hereKept,
    detailsEditedThere: !details.thereKept,
    synced: agreed.chart !== null && agreed.details !== null,
  }
}

const holds = (rule: (song: ReturnType<typeof about>, decision: SongDecision) => boolean) => {
  for (const song of CASES) {
    const decision = decideSong(song)
    assert.ok(rule(about(song), decision), JSON.stringify({ song, decision }))
  }
}

describe('what is decided, in every case there is', () => {
  test('there are cases of every decision, so that no rule holds for want of one', () => {
    const decisions = new Set(
      CASES.map(song => {
        const { reason: _reason, ...decision } = { reason: '', ...decideSong(song) }
        return JSON.stringify(decision)
      })
    )
    assert.deepEqual(
      [...decisions].sort(),
      [
        { do: 'settle' },
        { do: 'take-details' },
        { do: 'upload', takeDetails: false },
        { do: 'upload', takeDetails: true },
        { do: 'download', keepDetails: false },
        { do: 'download', keepDetails: true },
        { do: 'clash', kind: 'chart' },
        { do: 'clash', kind: 'details' },
        { do: 'clash', kind: 'unsynced' },
      ]
        .map(decision => JSON.stringify(decision))
        .sort()
    )
  })

  test('two that are the same are settled, and no others', () => {
    holds((song, decision) => (song.sameChart && song.sameDetails) === (decision.do === 'settle'))
  })

  test('a chart edited here is never written over', () => {
    holds((song, decision) => decision.do !== 'download' || !song.chartEditedHere)
  })

  test('a chart edited there is never written over', () => {
    holds((song, decision) => decision.do !== 'upload' || song.sameChart || !song.chartEditedThere)
  })

  test('details edited here are never written over, once a song was synced', () => {
    holds((song, decision) => {
      const taken =
        decision.do === 'take-details' ||
        (decision.do === 'download' && !decision.keepDetails) ||
        (decision.do === 'upload' && decision.takeDetails)
      return !song.synced || !taken || song.sameDetails || !song.detailsEditedHere
    })
  })

  test('details edited there are never written over, once a song was synced', () => {
    holds((song, decision) => {
      const sent = decision.do === 'upload' && !decision.takeDetails
      return !song.synced || !sent || song.sameDetails || !song.detailsEditedThere
    })
  })

  test('details the library has exactly as they were agreed are not taken: what differs here is this device’s to send', () => {
    for (const song of CASES) {
      const { sameChart, sameDetails } = about(song)
      if (!sameChart || sameDetails || song.details.there !== song.agreed.details) continue
      assert.deepEqual(decideSong(song), { do: 'upload', takeDetails: false }, JSON.stringify(song))
    }
  })

  test('a song that has agreed on a chart but on no details has its chart sent or taken, and clashes over details only where it is sent', () => {
    for (const song of CASES) {
      if (song.agreed.chart === null || song.agreed.details !== null) continue
      const { sameChart, sameDetails, chartEditedHere, chartEditedThere } = about(song)
      if (sameChart || (chartEditedHere && chartEditedThere)) continue
      const { reason: _reason, ...decision } = { reason: '', ...decideSong(song) }
      const expected = chartEditedThere
        ? { do: 'download', keepDetails: false }
        : sameDetails
          ? { do: 'upload', takeDetails: false }
          : { do: 'clash', kind: 'details' }
      assert.deepEqual(decision, expected, JSON.stringify(song))
    }
  })

  test('details are kept from a download only where they are to be sent, or it would go round for ever', () => {
    holds(
      (song, decision) =>
        decision.do !== 'download' ||
        !decision.keepDetails ||
        (song.detailsEditedHere && !song.detailsEditedThere)
    )
  })

  test('a synced song clashes where one part was changed in both places, differently, and nowhere else', () => {
    holds((song, decision) => {
      if (!song.synced) return true
      const chart = !song.sameChart && song.chartEditedHere && song.chartEditedThere
      const details = !song.sameDetails && song.detailsEditedHere && song.detailsEditedThere
      const kind = chart ? 'chart' : details ? 'details' : null
      return kind === (decision.do === 'clash' ? decision.kind : null)
    })
  })

  test('a song that was never synced is not sent or taken over one with another chart: a person chooses', () => {
    for (const song of CASES) {
      if (song.agreed.chart !== null || song.agreed.details !== null) continue
      const { sameChart, sameDetails } = about(song)
      const decision = decideSong(song)
      const expected = !sameChart ? 'unsynced' : sameDetails ? null : 'details'
      assert.equal(decision.do === 'clash' ? decision.kind : null, expected, JSON.stringify(song))
    }
  })
})

// ---- generated hashes ----

const hash = fc.constantFrom('p', 'q', 'r', 's')
const maybeHash = fc.option(hash, { nil: null })
const compared: fc.Arbitrary<ComparedSong> = fc
  .record({
    chart: fc.record({ here: hash, there: hash }),
    details: fc.record({ here: hash, there: hash, old: fc.tuple(fc.boolean(), fc.boolean()) }),
    agreed: fc.record({ chart: maybeHash, details: maybeHash }),
  })
  .map(({ chart, details: { here, there, old }, agreed }) => ({
    chart,
    details: {
      here,
      there,
      hereKept: agreed.details !== null && (here === agreed.details || old[0]),
      thereKept: agreed.details !== null && (there === agreed.details || old[1]),
    },
    agreed,
  }))

describe('what is decided, for any hashes', () => {
  test('is by which are equal, and not by what they are', async () => {
    const others = fc.uniqueArray(fc.string({ minLength: 1 }), { minLength: 4, maxLength: 4 })
    await fc.assert(
      fc.property(compared, others, (song, names) => {
        const renamed = <T extends string | null | undefined>(value: T) =>
          (value ? names['pqrs'.indexOf(value)] : value) as T
        assert.deepEqual(
          decideSong({
            chart: { here: renamed(song.chart.here), there: renamed(song.chart.there) },
            details: {
              ...song.details,
              here: renamed(song.details.here),
              there: renamed(song.details.there),
            },
            agreed: { chart: renamed(song.agreed.chart), details: renamed(song.agreed.details) },
          }),
          decideSong(song)
        )
      }),
      params
    )
  })

  test('is a clash whichever of the two is looked from', async () => {
    await fc.assert(
      fc.property(compared, song => {
        // (a song that was never synced is sent, and not taken: which of the two is the library matters then)
        fc.pre(song.agreed.chart !== null && song.agreed.details !== null)
        const { chart, details, agreed } = song
        const mirrored = decideSong({
          chart: { here: chart.there as string, there: chart.here },
          details: {
            here: details.there,
            there: details.here,
            hereKept: details.thereKept,
            thereKept: details.hereKept,
          },
          agreed,
        })
        assert.equal(mirrored.do === 'clash', decideSong(song).do === 'clash')
      }),
      params
    )
  })
})

describe('what was agreed, where an answer was lost', () => {
  const before = fc.oneof(
    fc.record({ chart: hash, details: hash }),
    fc.constant<Agreed>({ chart: null, details: null })
  )
  const there = fc.record({ chart: maybeHash, details: hash })

  test('is what the library holds of what was sent from here, and what it was of the rest', async () => {
    const sent = fc.record({ chart: fc.boolean(), details: fc.boolean() })
    await fc.assert(
      fc.property(before, there, sent, (before, there, sent) => {
        const learnt = agreedByUpload(before, there, sent)
        const chart = sent.chart ? there.chart : before.chart
        if (!chart || (!sent.chart && !sent.details)) return assert.equal(learnt, null)
        const details = sent.details ? there.details : before.details
        assert.deepEqual(learnt, { chart, details })
      }),
      params
    )
  })

  test('leaves nothing to choose: whatever was changed here since is sent', async () => {
    await fc.assert(
      fc.property(before, there, hash, hash, (before, there, chart, details) => {
        fc.pre(there.chart !== null)
        const agreed = agreedByUpload(before, there, { chart: true, details: true })
        assert.ok(agreed)
        const decision = decideSong({
          chart: { here: chart, there: there.chart },
          details: {
            here: details,
            there: there.details,
            hereKept: details === agreed.details,
            thereKept: there.details === agreed.details,
          },
          agreed,
        })
        const same = chart === there.chart && details === there.details
        assert.deepEqual(decision, same ? { do: 'settle' } : { do: 'upload', takeDetails: false })
      }),
      params
    )
  })
})

// ---- deletions ----

describe('what is done of a deletion', () => {
  // (each is not deleted, in either of the ways that is written, or deleted at one of two times)
  const TIMES = [null, undefined, '2026-12-01T00:00:00.000Z', '2026-12-02T00:00:00.000Z']
  const every = TIMES.flatMap(here =>
    TIMES.flatMap(there => BOOLEANS.map(changedHere => ({ here, there, changedHere })))
  )
  const isDeleted = (at: string | null | undefined) => Boolean(at)

  test('what was done here is sent where the library has it otherwise, and nothing else ever is', () => {
    for (const song of every)
      assert.equal(
        decideDeletion(song) === 'send',
        song.changedHere && isDeleted(song.here) !== isDeleted(song.there),
        JSON.stringify(song)
      )
  })

  test('nothing is done only where the two are the same and nothing here waits to be sent', () => {
    for (const song of every)
      assert.equal(
        decideDeletion(song) === 'settled',
        !song.changedHere && (song.here ?? null) === (song.there ?? null),
        JSON.stringify(song)
      )
  })

  /** Devices that delete and restore a song, and sync as library-song-sync.ts does: whoever syncs last with a change of its own is right */
  test('devices that delete and restore a song end the same, and one that is alone in it has its way', async () => {
    const step = fc.record({
      device: fc.nat(1),
      do: fc.constantFrom('delete', 'restore', 'sync', 'sync, and it is lost'),
    })
    await fc.assert(
      fc.property(fc.array(step, { maxLength: 20 }), fc.boolean(), (steps, alone) => {
        let clock = 0
        const library = { deletedAt: null as string | null }
        const devices = [0, 1].map(() => ({ deletedAt: null as string | null, changed: false }))
        const sync = (device: (typeof devices)[number], lost: boolean) => {
          const decision = decideDeletion({
            here: device.deletedAt,
            there: library.deletedAt,
            changedHere: device.changed,
          })
          if (decision === 'settled') return
          if (decision === 'send') {
            if (lost) return
            library.deletedAt = device.deletedAt ? `library-${++clock}` : null
          }
          Object.assign(device, { deletedAt: library.deletedAt, changed: false })
        }
        for (const { device: at, do: what } of steps) {
          const device = devices[at]
          if (what.startsWith('sync')) sync(device, what !== 'sync')
          else if (!alone || at === 0)
            Object.assign(device, {
              deletedAt: what === 'delete' ? `here-${++clock}` : null,
              changed: true,
            })
        }
        const wanted = isDeleted(devices[0].deletedAt)
        for (const _ of [1, 2]) for (const device of devices) sync(device, false)
        for (const device of devices)
          assert.deepEqual(device, { deletedAt: library.deletedAt, changed: false })
        const byOne = steps.some(({ device, do: what }) => !device && !what.startsWith('sync'))
        if (alone && byOne) assert.equal(isDeleted(library.deletedAt), wanted)
      }),
      params
    )
  })
})

// ---- what the next sync may trust ----

describe('what the next sync takes from this one', () => {
  const chart = fc.constantFrom('one', 'two', 'three', 'four')
  const pass = fc.record({
    etag: fc.option(fc.constantFrom('"a"', '"b"'), { nil: null }),
    settled: fc.boolean(),
    charts: fc.array(chart, { maxLength: 4 }),
    replacedCharts: fc.array(chart, { maxLength: 3 }).map(charts => new Set(charts)),
  })

  test('is nothing where something is left to do, or the library has no name for how it was', async () => {
    await fc.assert(
      fc.property(pass, it => {
        assert.equal(whatToTrust(it) === null, !it.settled || it.etag === null)
      }),
      params
    )
  })

  test('is that nothing has changed only where no chart it looked at was written over after', async () => {
    await fc.assert(
      fc.property(pass, it => {
        const next = whatToTrust(it)
        if (!next) return
        const shared = it.charts.filter(each => it.replacedCharts.has(each))
        assert.equal(next.etag, shared.length ? null : it.etag)
      }),
      params
    )
  })
})

// ---- devices and a library, doing what is decided ----

interface Song {
  chart: string
  details: string
}
interface Device extends Song {
  agreed: Agreed
  /** What it sent with no answer */
  sent: Song[]
}
type Part = keyof Song
type Fault = 'none' | 'request lost' | 'answer lost'
type Step =
  | { do: 'edit'; device: number; part: Part; value: string }
  | { do: 'sync'; device: number; fault: Fault }

const FAULTS: Fault[] = ['none', 'request lost', 'answer lost']

/** One device's sync of the song, as library-song-sync.ts does what is decided */
function sync(device: Device, library: Song, fault: Fault): SongDecision {
  const learnt = agreedByUpload(device.agreed, library, {
    chart: device.sent.some(({ chart }) => chart === library.chart),
    details: device.sent.some(({ details }) => details === library.details),
  })
  if (learnt) Object.assign(device, { agreed: learnt, sent: [] })
  const decision = decideSong({
    chart: { here: device.chart, there: library.chart },
    details: {
      here: device.details,
      there: library.details,
      hereKept: device.details === device.agreed.details,
      thereKept: library.details === device.agreed.details,
    },
    agreed: device.agreed,
  })
  const agree = () => Object.assign(device, { agreed: { ...library }, sent: [] })
  switch (decision.do) {
    case 'settle':
      agree()
      break
    case 'take-details':
      device.details = library.details
      agree()
      break
    case 'download':
      device.chart = library.chart
      if (!decision.keepDetails) device.details = library.details
      agree()
      break
    case 'upload': {
      if (decision.takeDetails) {
        device.details = library.details
        agree()
      }
      const { chart, details } = device
      device.sent.push({ chart, details })
      if (fault !== 'request lost') Object.assign(library, { chart, details })
      if (fault === 'none') agree()
      break
    }
  }
  return decision
}

/** Steps for some devices. Few values, so that two of them do make the same edit, and one is put back to what it was */
const stepsFor = (devices: number, part: fc.Arbitrary<Part>) =>
  fc.array(
    fc.oneof(
      fc.record({
        do: fc.constant('edit' as const),
        device: fc.nat(devices - 1),
        part,
        value: fc.constantFrom('v', 'w', 'x', 'y', 'z'),
      }),
      fc.record({
        do: fc.constant('sync' as const),
        device: fc.nat(devices - 1),
        fault: fc.constantFrom(...FAULTS),
      })
    ),
    { minLength: 1, maxLength: 25 }
  )
const anyPart = fc.constantFrom<Part>('chart', 'details')

function start(count: number) {
  const library: Song = { chart: 'v', details: 'v' }
  const devices = Array.from(
    { length: count },
    (): Device => ({ ...library, agreed: { ...library }, sent: [] })
  )
  return { library, devices }
}

/** Sync them all with nothing going wrong until nothing is done: what each last decided */
function settle(devices: Device[], library: Song): SongDecision[] {
  for (let round = 0; round < 5; round++) {
    const decisions = devices.map(device => sync(device, library, 'none'))
    if (decisions.every(decision => decision.do === 'settle' || decision.do === 'clash'))
      return decisions
  }
  return assert.fail('it went on and on')
}

describe('devices that do what is decided', () => {
  test('one alone never clashes, whatever is lost, and the library ends with what it last had', async () => {
    await fc.assert(
      fc.property(stepsFor(1, anyPart), (steps: Step[]) => {
        const { library, devices } = start(1)
        const [device] = devices
        for (const step of steps) {
          if (step.do === 'edit') device[step.part] = step.value
          else {
            const { chart, details } = device
            assert.notEqual(sync(device, library, step.fault).do, 'clash')
            assert.deepEqual([device.chart, device.details], [chart, details])
          }
        }
        const { chart, details } = device
        assert.deepEqual(settle(devices, library), [{ do: 'settle' }])
        assert.deepEqual(library, { chart, details })
      }),
      params
    )
  })

  test('two that change different parts never clash, and both edits reach everybody', async () => {
    await fc.assert(
      fc.property(stepsFor(2, anyPart), (steps: Step[]) => {
        const { library, devices } = start(2)
        const last: Song = { ...library }
        const owned: Part[] = ['chart', 'details']
        for (const step of steps) {
          const device = devices[step.device]
          if (step.do === 'edit') {
            // (each has a part of its own, whichever the step names)
            const part = owned[step.device]
            device[part] = step.value
            last[part] = step.value
          } else assert.notEqual(sync(device, library, step.fault).do, 'clash')
        }
        settle(devices, library)
        assert.deepEqual(library, last)
        for (const { chart, details } of devices) assert.deepEqual({ chart, details }, last)
      }),
      params
    )
  })

  // Found by the test above on 2026-12-28, in its 13,286th case: the first upload that was lost was still remembered, with the details as
  // they were then, so when the other device put them back they were taken for this device's own
  test('details that another device puts back are not taken for an upload of this one’s that was lost', () => {
    const { library, devices } = start(2)
    const [one, other] = devices
    one.chart = 'z'
    sync(one, library, 'request lost')
    other.details = 'x'
    sync(other, library, 'none')
    sync(one, library, 'request lost')
    other.details = 'v'
    sync(other, library, 'none')
    settle(devices, library)
    assert.deepEqual(library, { chart: 'z', details: 'v' })
  })

  test('two that change the same parts end the same, or are told to choose', async () => {
    let clashed = 0
    await fc.assert(
      fc.property(stepsFor(2, anyPart), (steps: Step[]) => {
        const { library, devices } = start(2)
        for (const step of steps) {
          const device = devices[step.device]
          if (step.do === 'edit') device[step.part] = step.value
          else sync(device, library, step.fault)
        }
        const decisions = settle(devices, library)
        for (const [at, { chart, details }] of devices.entries()) {
          if (decisions[at].do === 'clash') clashed++
          else assert.deepEqual({ chart, details }, library)
        }
      }),
      params
    )
    assert.ok(clashed > 0, 'some of them clash, so the steps do reach it')
  })

  test('one that clashes changes nothing, here or there', async () => {
    await fc.assert(
      fc.property(stepsFor(2, anyPart), (steps: Step[]) => {
        const { library, devices } = start(2)
        for (const step of steps) {
          const device = devices[step.device]
          if (step.do === 'edit') {
            device[step.part] = step.value
            continue
          }
          const [song, there] = [{ chart: device.chart, details: device.details }, { ...library }]
          if (sync(device, library, step.fault).do !== 'clash') continue
          assert.deepEqual({ chart: device.chart, details: device.details }, song)
          assert.deepEqual(library, there)
        }
      }),
      params
    )
  })
})
