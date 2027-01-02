/**
 * Upgrading a database (docs/MIGRATIONS.md): from every version this build upgrades, it becomes the
 * database a new device gets. The snapshot of what each version had is written out in
 * old-database.ts, so a change to the stores that skips it, or a version without a snapshot, fails here.
 */
import { expect } from '@open-wc/testing'
import { ChordlessDB } from '../src/js/db.ts'
import { DB_VERSION, OLDEST_UPGRADABLE } from '../src/js/release-versions.ts'
import { SpaceDataStore } from '../src/js/sync/space-data-store.ts'
import {
  oldDatabase,
  SCHEMA_V14,
  SCHEMA_V15,
  SCHEMA_V16,
  SCHEMA_V17,
  type StoreShape,
  schemaOf,
} from './old-database.ts'
import { deleteDatabase } from './test-helpers.ts'

const { describe, it } = window

const OLDEST = OLDEST_UPGRADABLE

/** What each version below the current one had: add one when DB_VERSION goes up */
const SCHEMAS: Record<number, StoreShape[]> = {
  14: SCHEMA_V14,
  15: SCHEMA_V15,
  16: SCHEMA_V16,
  17: SCHEMA_V17,
  // (it gave fields of the songs and setlists other names: the stores stayed the same)
  18: SCHEMA_V17,
}

async function schemaAfterOpening(name: string): Promise<StoreShape[]> {
  const db = new ChordlessDB(name)
  await db.init()
  try {
    return schemaOf(db.db as IDBDatabase)
  } finally {
    db.db?.close()
    await deleteDatabase(name)
  }
}

describe('ChordlessDB upgrading', () => {
  it('has a snapshot of every version it upgrades from', () => {
    const expected = Array.from({ length: DB_VERSION - OLDEST }, (_, i) => OLDEST + i)
    expect(Object.keys(SCHEMAS).map(Number)).to.deep.equal(expected)
  })

  for (const [version, schema] of Object.entries(SCHEMAS)) {
    it(`gives a database of version ${version} the stores and indexes a new one has`, async () => {
      const fresh = await schemaAfterOpening(`test-fresh-${crypto.randomUUID()}`)
      const old = await oldDatabase(Number(version), schema)
      expect(await schemaAfterOpening(old)).to.deep.equal(fresh)
    })
  }

  it('keeps offline edits, deletions and their base revisions through an upgrade and restart', async () => {
    const base = {
      setlistId: 'sunday',
      name: 'Morning',
      date: '2026-12-20',
      time: '',
      type: '',
      leaderId: null,
      leaderName: null,
      createdBy: null,
      createdAt: '2026-12-18T12:00:00Z',
      modifiedAt: '2026-12-19T12:00:00Z',
      version: 4,
      songs: [],
      body: { extra: 'keep' },
    }
    const queued = [
      {
        id: 'a',
        base,
        change: {
          kind: 'setlist',
          id: base.setlistId,
          op: 'put',
          baseVersion: 4,
          record: { ...base, name: 'Edited offline' },
        },
      },
      {
        id: 'b',
        base: { ...base, setlistId: 'evening', version: 7 },
        change: { kind: 'setlist', id: 'evening', op: 'delete', baseVersion: 7 },
      },
    ]
    const name = await oldDatabase(16, SCHEMA_V16, { space_outbox: queued })
    const pending = async () => {
      const db = new ChordlessDB(name)
      await db.init()
      try {
        return await new SpaceDataStore(db).pending()
      } finally {
        db.db?.close()
      }
    }
    try {
      expect(await pending()).to.deep.equal(queued)
      expect(await pending()).to.deep.equal(queued)
    } finally {
      await deleteDatabase(name)
    }
  })

  for (const version of [15, 16, 17]) {
    it(`gives the songs and cues of a database of version ${version} the names they have now, each where it was`, async () => {
      const ids = ['one', 'two', 'three']
      const song = (uuid: string) => ({
        uuid,
        id: `song-${uuid}`,
        variantOf: uuid === 'one' ? null : 'one',
        isDefault: true,
        variantLabel: `Label ${uuid}`,
        title: `Title ${uuid}`,
        ccliNumber: '1',
        key: 'G',
        chordproFileId: `chart-${uuid}`,
        modifiedDate: '2026-12-01',
      })
      const cues = [{ id: 'cue', anchor: { kind: 'song' } }]
      const entry = (uuid: string) => ({ order: 0, songId: `song-${uuid}`, songUuid: uuid })
      const setlist = (id: string) => ({
        id,
        date: '2026-12-06',
        songs: [
          { ...entry('one'), annotations: cues, notes: 'after' },
          { ...entry('two'), local: true },
        ],
      })
      const name = await oldDatabase(version, SCHEMAS[version], {
        songs: ids.map(song),
        // (and one that never had its songs: it must not stop the others)
        setlists: [...ids.map(setlist), { id: 'without', date: '2026-12-06' }],
      })
      const read = async () => {
        const db = new ChordlessDB(name)
        await db.init()
        try {
          const tx = (db.db as IDBDatabase).transaction(['songs', 'setlists', 'song_index'])
          const all = (store: string) =>
            new Promise<Record<string, unknown>[]>((resolve, reject) => {
              const request = tx.objectStore(store).getAll()
              request.onsuccess = () => resolve(request.result)
              request.onerror = () => reject(request.error)
            })
          return {
            songs: await all('songs'),
            setlists: await all('setlists'),
            index: await all('song_index'),
          }
        } finally {
          db.db?.close()
        }
      }
      try {
        const now = await read()
        const were = ids.map(song).sort((a, b) => a.uuid.localeCompare(b.uuid))
        // (what version 16 gave a record of an older one is still there)
        const added = version < 16 ? { version: null } : {}
        const text = (record: object, ...names: [string, string][]) =>
          names.reduce(
            (all, [was, is]) => all.replace(`"${was}"`, `"${is}"`),
            JSON.stringify(record)
          )
        expect(now.songs.map(each => JSON.stringify(each))).to.deep.equal(
          were.map(each =>
            text(
              { ...each, ...added },
              ['variantOf', 'versionOf'],
              ['variantLabel', 'versionLabel']
            )
          )
        )
        expect(now.setlists).to.have.length(4)
        for (const { songs, ...rest } of now.setlists) {
          expect(rest).to.deep.equal({ id: rest.id, date: '2026-12-06', ...added })
          if (rest.id === 'without') {
            expect(songs).to.equal(undefined)
            continue
          }
          const [first, second] = setlist('').songs
          const named = (uuid: string) =>
            version < 16 ? { title: `Title ${uuid}`, ccli: '1' } : {}
          expect((songs as object[]).map(each => JSON.stringify(each))).to.deep.equal([
            text({ ...first, ...named('one') }, ['annotations', 'cues']),
            JSON.stringify({ ...second, ...named('two') }),
          ])
        }
        // (the library's index, which version 16 made, has them too)
        if (version < 16)
          expect(now.index.map(each => each.versionLabel)).to.deep.equal(
            were.map(each => each.variantLabel)
          )
        expect(await read()).to.deep.equal(now)
      } finally {
        await deleteDatabase(name)
      }
    })
  }

  for (const version of [16, 17, 18]) {
    it(`gives what a database of version ${version} has to send the names the library has now`, async () => {
      const cues = [{ id: 'cue', anchor: { kind: 'song' } }]
      const indexed = {
        songUuid: 'one',
        songId: 'song-one',
        variantOf: null,
        variantLabel: 'Label',
      }
      const setlist = (...songs: object[]) => ({ setlistId: 'sunday', name: 'Morning', songs })
      const sent = { songUuid: 'one', annotations: cues, notes: 'after' }
      const waiting = [
        {
          id: 'a',
          base: setlist({ ...sent, annotations: [] }),
          change: {
            kind: 'setlist',
            id: 'sunday',
            op: 'put',
            baseVersion: 4,
            record: setlist(sent),
          },
          attempts: [setlist(sent)],
        },
        {
          id: 'b',
          base: indexed,
          change: { kind: 'song', id: 'one', op: 'put', baseVersion: 1, record: indexed },
          refusal: { status: 'invalid', reason: 'why' },
        },
        {
          id: 'c',
          base: null,
          change: { kind: 'setlist', id: 'new', op: 'put', baseVersion: null, record: setlist() },
        },
        { id: 'd', base: setlist(sent), change: { kind: 'setlist', id: 'gone', op: 'delete' } },
        {
          id: 'e',
          base: null,
          change: { kind: 'person', id: 'p', op: 'put', record: { name: 'P' } },
        },
      ]
      const name = await oldDatabase(version, SCHEMAS[version], {
        song_index: [indexed],
        space_outbox: waiting,
      })
      const db = new ChordlessDB(name)
      await db.init()
      try {
        const all = (store: string) =>
          new Promise<object[]>((resolve, reject) => {
            const request = (db.db as IDBDatabase).transaction(store).objectStore(store).getAll()
            request.onsuccess = () => resolve(request.result)
            request.onerror = () => reject(request.error)
          })
        const now = (records: object[]) =>
          JSON.stringify(records)
            .replaceAll('"variantOf"', '"versionOf"')
            .replaceAll('"variantLabel"', '"versionLabel"')
            .replaceAll('"annotations"', '"cues"')
        expect(JSON.stringify(await all('song_index'))).to.equal(now([indexed]))
        expect(JSON.stringify(await all('space_outbox'))).to.equal(now(waiting))
      } finally {
        db.db?.close()
        await deleteDatabase(name)
      }
    })
  }

  it('is of the current version once opened', async () => {
    const name = await oldDatabase(OLDEST, SCHEMAS[OLDEST])
    const db = new ChordlessDB(name)
    await db.init()
    try {
      expect(db.db?.version).to.equal(DB_VERSION)
    } finally {
      db.db?.close()
      await deleteDatabase(name)
    }
  })
})
