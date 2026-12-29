/**
 * A small in-memory stand-in for the server's setlists, for tests of the device's sync
 * (`space-data-model.test.ts`). It follows the Worker's rules for writing a setlist (a write names
 * the version it is based on; a stale one is a conflict that answers with the current record), and
 * is checked against the Worker itself, with the real handler and the real migrations, by
 * `space-server-contract.node.test.ts`: a fake nobody checks only repeats what its author thought
 * the server does.
 *
 * It does not validate (the device's records are valid by construction, which the contract test
 * checks against the Worker's own `parseSetlist`), and it has no library to hold songs in.
 */
import type { Setlist } from '../src/js/data-types.ts'
import { sharedRecord } from '../src/js/sync/space-data-records.ts'
import type {
  SpaceData,
  SpaceOp,
  SpaceOpResult,
  SpaceSetlist,
  SpaceSetlistSong,
} from '../src/js/sync/space-data-types.ts'
import { makeEntry, makeSetlist } from './builders.ts'

const clone = <T>(value: T): T => structuredClone(value)

/** What the tests make records from: valid for the Worker, so that its rules are the ones that apply */
export const MODEL = {
  setlists: ['L1', 'L2'],
  songs: ['a', 'b', 'c', 'd'],
  dates: ['2026-12-06', '2026-12-13', '2026-12-20', '2026-12-27'],
  /** Before the start of the window a read may be limited to (the first date is its start) */
  oldDate: '2026-01-01',
  words: ['x', 'y', 'z', 'w'],
} as const

/** A song of a setlist, as the server holds it */
export const entryFor = (
  songId: string,
  over: Partial<SpaceSetlistSong> = {}
): SpaceSetlistSong => ({
  songUuid: `uuid-${songId}`,
  songId,
  title: `Song ${songId}`,
  ccli: null,
  key: null,
  tempo: null,
  notes: '',
  annotations: [],
  extra: {},
  ...over,
})

/** A setlist at the start: the first two songs of the model, at version 1 */
/** A setlist as the server holds it when it has it from the start: its first version */
export const serverSetlist = (setlist: Setlist): SpaceSetlist => ({
  ...(sharedRecord('setlist', setlist) as SpaceSetlist),
  version: 1,
  modifiedAt: 't0',
})

export const initialSetlist = (id: string): SpaceSetlist =>
  serverSetlist(
    makeSetlist({
      id,
      name: 'start',
      date: MODEL.dates[0],
      songs: MODEL.songs
        .slice(0, 2)
        .map((song, order) =>
          makeEntry({ songId: song, songUuid: `uuid-${song}`, title: `Song ${song}`, order })
        ),
    })
  )

export class FakeServer {
  setlists = new Map<string, SpaceSetlist>()
  /** When set, a read that does not ask for everything answers only the setlists dated from this day on, as the Worker does */
  windowFrom: string | null = null
  #etag = 1
  #clock = 0

  /** What a read of the space's data answers with (a 304 for the version the device has) */
  read({ all, etag }: { all: boolean; etag: string | null }) {
    if (!all && etag === `e${this.#etag}`) return { unchanged: true as const }
    const from = all ? null : this.windowFrom
    const data: SpaceData = {
      songs: [],
      setlists: [...this.setlists.values()]
        .filter(list => from === null || list.date >= from)
        .map(clone),
      people: [],
      padSets: [],
      from,
    }
    return { data, etag: `e${this.#etag}` }
  }

  /** Each change in turn: made, or refused as the Worker would (`worker/src/personal-setlists.ts`) */
  write(ops: SpaceOp[]): SpaceOpResult[] {
    return ops.map(op => {
      const current = this.setlists.get(op.id)
      const base = op.baseVersion ?? null
      if (op.op === 'delete') {
        // (a delete with no version goes whatever the version; one from a version that is not the current one is refused; one of nothing is done)
        if (!current) return { status: 'ok', version: 0 }
        if (base !== null && current.version !== base)
          return { status: 'conflict', current: clone(current) }
        this.setlists.delete(op.id)
        this.#etag++
        return { status: 'ok', version: 0 }
      }
      if (base === null && current) return { status: 'conflict', current: clone(current) }
      if (base !== null && !current) return { status: 'missing' }
      if (base !== null && current && current.version !== base)
        return { status: 'conflict', current: clone(current) }
      const next = {
        ...clone(op.record as SpaceSetlist),
        version: (current?.version ?? 0) + 1,
        modifiedAt: `t${++this.#clock}`,
      }
      this.setlists.set(op.id, next)
      this.#etag++
      return { status: 'ok', version: next.version }
    })
  }
}
