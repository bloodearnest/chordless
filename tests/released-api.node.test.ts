import assert from 'node:assert/strict'
import test from 'node:test'
import { allocate } from '../scripts/client-release.ts'
import { protectedClients } from '../scripts/released-api.ts'
import { CLIENT_API_VERSION } from '../src/js/release-versions.ts'

const releases = [1, 2, 3, 4].map(n =>
  allocate(
    {
      buildId: String(n).repeat(64),
      apiMajor: n < 3 ? 1 : 2,
      indexedDB: { version: 17, oldestUpgradable: 14 },
    },
    [],
    'commit',
    new Date(`2026-12-0${n}T00:00:00Z`)
  )
)
const versions = releases.map(r => r.version).reverse()
const policy = { supported: [1, 2], retired: [] }

test('protects the last two successful publications and distinct rollback targets', () => {
  const [current, previous, older] = versions
  const targets = protectedClients(versions, releases, [older, current, older], policy)
  assert.deepEqual(
    targets.map(r => r.version),
    [current, previous, older]
  )
  // A newer reservation that never went live does not displace a published client.
  assert.deepEqual(protectedClients(versions.slice(1), releases, [], policy), [
    releases[2],
    releases[1],
  ])
})

test('retirement or omission blocks deployment while a protected client needs the API', () => {
  const other = CLIENT_API_VERSION === 1 ? 2 : 1
  const limited = { supported: [CLIENT_API_VERSION], retired: [] }
  const client = { ...releases[0], apiMajor: other }
  const latest = releases.slice(2).map(r => ({ ...r, apiMajor: CLIENT_API_VERSION }))
  const records = [client, ...latest]
  const published = records.map(r => r.version).reverse()
  assert.doesNotThrow(() => protectedClients(published, records, [], limited))
  assert.throws(() => protectedClients(published, records, [client.version], limited), /needs API/)
  assert.throws(
    () => protectedClients(published.slice(1), records, [], { ...policy, retired: [other] }),
    /needs API/
  )
  assert.throws(
    () => protectedClients(published, records, [], { supported: [other], retired: [] }),
    /Candidate client/
  )
})

test('missing history, orphan publications and unpublished rollback targets fail closed', () => {
  assert.throws(
    () => protectedClients([], releases, [], policy),
    /Missing published client history/
  )
  assert.throws(
    () => protectedClients(versions, releases.slice(0, 3), [], policy),
    /Missing published client record/
  )
  assert.throws(
    () => protectedClients(versions.slice(0, 2), releases, [versions[2]], policy),
    /Missing published client record/
  )
})

test('retiring an API keeps the full local IndexedDB database upgrade path', () => {
  const candidate = { apiMajor: 2, indexedDB: { oldestUpgradable: 14, version: 18 } }
  const v2 = { supported: [2], retired: [1] }
  const recent = releases
    .slice(2)
    .map(r => ({ ...r, indexedDB: { oldestUpgradable: 16, version: 17 } }))
  const check = (indexedDB: typeof candidate.indexedDB) => {
    const history = [{ ...releases[0], indexedDB }, ...recent]
    const published = history.map(r => r.version).reverse()
    return protectedClients(published, history, [], v2, candidate)
  }
  assert.deepEqual(check({ oldestUpgradable: 14, version: 18 }), [...recent].reverse())
  assert.throws(() => check({ oldestUpgradable: 13, version: 17 }), /2026\.12\.01\.1.*v13/)
  assert.throws(() => check({ oldestUpgradable: 14, version: 19 }), /2026\.12\.01\.1.*v19/)
  assert.throws(() => protectedClients(versions, recent, [], v2, candidate), /Missing published/)
})

test('checks published schema ranges, ignoring reservations that never shipped', () => {
  const reserved = { ...releases[0], indexedDB: { oldestUpgradable: 14, version: 99 } }
  assert.doesNotThrow(() =>
    protectedClients(versions.slice(0, 3), [reserved, ...releases.slice(1)], [], policy)
  )
  for (const indexedDB of [
    { oldestUpgradable: 0, version: 17 },
    { oldestUpgradable: 16, version: 15 },
    { oldestUpgradable: 14, version: 16.5 },
    { oldestUpgradable: NaN, version: 17 },
  ]) {
    const invalid = { ...releases[0], indexedDB }
    assert.throws(
      () => protectedClients(versions, [invalid, ...releases.slice(1)], [], policy),
      /invalid local IndexedDB/
    )
    assert.throws(
      () => protectedClients(versions, releases, [], policy, invalid),
      /Candidate client has an invalid/
    )
  }
})
