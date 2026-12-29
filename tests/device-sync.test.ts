/** Whether this device has what the others have, as the This device page says it (src/js/sync/device-sync.ts) */
import { expect } from '@open-wc/testing'
import { openLibrary } from '../src/js/app/device-data.ts'
import type { LibraryRecord, LibraryRegistry } from '../src/js/spaces/libraries-db.ts'
import {
  type DeviceSync,
  deviceSync,
  leastRecentSync,
  syncStatus,
  waitingChanges,
  waitingIn,
} from '../src/js/sync/device-sync.ts'
import { transactionDone } from '../src/js/utils/idb.ts'

const { describe, it } = window

const NOW = new Date('2026-12-23T12:00:00.000Z')
const ago = (minutes: number) => new Date(NOW.getTime() - minutes * 60_000).toISOString()
const entry = (id: string, kind: string, refusal?: { status: string; reason: string }) => ({
  id,
  change: { kind, id: `${kind}-1`, op: 'delete', baseVersion: null },
  base: null,
  ...(refusal ? { refusal } : {}),
})

describe('syncStatus', () => {
  const status = (sync: Partial<DeviceSync>) =>
    syncStatus({ signedIn: true, synced: ago(5), waiting: 0, refused: 0, ...sync }, NOW)

  it('says when it last synced', () => {
    expect(status({})).to.include({ state: 'synced', look: 'good', label: 'Synced 5 minutes ago' })
  })

  it('says it may be behind after a day, or before the first sync', () => {
    expect(status({ synced: ago(23 * 60) }).state).to.equal('synced')
    expect(status({ synced: ago(3 * 24 * 60) })).to.include({
      state: 'stale',
      look: 'warn',
      label: 'Synced 3 days ago',
    })
    expect(status({ synced: null }).state).to.equal('never')
  })

  it('says how many changes wait, whenever it last synced', () => {
    expect(status({ waiting: 1 }).label).to.equal('1 setlist change to send')
    expect(status({ waiting: 2 })).to.include({
      state: 'waiting',
      label: '2 setlist changes to send',
    })
    expect(status({ waiting: 2 }).detail).to.contain('Synced 5 minutes ago.')
    expect(status({ waiting: 2, synced: null }).detail).to.not.contain('Synced')
  })

  it('says first how many the server did not accept, as they do not go by themselves', () => {
    expect(status({ waiting: 2, refused: 1 })).to.include({
      state: 'refused',
      look: 'warn',
      label: '1 setlist not synced',
    })
  })

  it('has nothing to warn of for someone who is not signed in', () => {
    expect(status({ signedIn: false, synced: null, waiting: 3 })).to.include({
      state: 'signed-out',
      look: 'none',
    })
  })

  it('says so when it cannot be read', () => {
    expect(syncStatus(null).state).to.equal('unknown')
  })
})

describe('what the sync is worked out from', () => {
  it('takes the least recent sync, and none if any space has not had one', () => {
    expect(leastRecentSync([ago(1), ago(9), ago(5)])).to.equal(ago(9))
    expect(leastRecentSync([ago(1), null])).to.equal(null)
    expect(leastRecentSync([])).to.equal(null)
  })

  it('counts setlist changes, not those the server refused, which stay here on purpose', () => {
    const refused = { status: 'forbidden', reason: 'A reader' }
    expect(
      waitingIn([
        entry('1', 'setlist'),
        entry('2', 'setlist', refused),
        entry('3', 'person'),
      ] as unknown as Parameters<typeof waitingIn>[0])
    ).to.equal(1)
  })

  it('counts what waits in the local IndexedDB database of each library, and leaves it there', async () => {
    const library = {
      id: `sync-test-${crypto.randomUUID()}`,
      kind: 'personal',
      name: 'Mine',
      movedFrom: [],
      movedAt: '',
      syncAfter: 'done',
    } as LibraryRecord
    const registry = {
      init: async () => {},
      listLibraries: async () => [library],
    } as unknown as LibraryRegistry
    const db = await openLibrary(library)
    const tx = (db.db as IDBDatabase).transaction('space_outbox', 'readwrite')
    tx.objectStore('space_outbox').put(entry('1', 'setlist'))
    tx.objectStore('space_outbox').put(entry('2', 'setlist'))
    tx.objectStore('space_outbox').put(entry('3', 'setlist', { status: 'invalid', reason: 'x' }))
    tx.objectStore('space_outbox').put(entry('4', 'setlist', { status: 'forbidden', reason: 'x' }))
    await transactionDone(tx)
    db.db?.close()
    for (const _ of [1, 2])
      expect(await waitingChanges(registry)).to.deep.equal({ waiting: 2, refused: 1 })
  })

  it('reads this device', async () => {
    const sync = await deviceSync()
    expect(sync.signedIn).to.equal(false)
    expect(sync.waiting).to.be.a('number')
  })
})
