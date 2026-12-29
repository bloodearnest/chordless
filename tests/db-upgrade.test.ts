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
  type StoreShape,
  schemaOf,
} from './old-database.ts'
import { deleteDatabase } from './test-helpers.ts'

const { describe, it } = window

const OLDEST = OLDEST_UPGRADABLE

/** What each version below the current one had: add one when DB_VERSION goes up */
const SCHEMAS: Record<number, StoreShape[]> = { 14: SCHEMA_V14, 15: SCHEMA_V15, 16: SCHEMA_V16 }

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
