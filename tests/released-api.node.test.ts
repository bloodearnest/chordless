import assert from 'node:assert/strict'
import test from 'node:test'
import { allocate } from '../scripts/client-release.ts'
import { majorOf } from '../scripts/openapi-major.ts'
import { LET_GO, oneADay, protectedClients } from '../scripts/released-api.ts'
import { CLIENT_API_VERSION } from '../src/js/release-versions.ts'
import { deployedApiVersions } from '../worker/src/api.ts'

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
  const targets = protectedClients(
    versions,
    releases,
    { rollback: [older, current, older] },
    policy
  )
  assert.deepEqual(
    targets.map(r => r.version),
    [current, previous, older]
  )
  // A newer reservation that never went live does not displace a published client.
  assert.deepEqual(protectedClients(versions.slice(1), releases, {}, policy), [
    releases[2],
    releases[1],
  ])
})

test('data is sent through the last version of each day, for two weeks up to the newest publication', () => {
  const published = [
    '2026.12.29.2',
    '2026.12.29.10',
    '2026.12.28.1',
    '2026.12.16.3',
    '2026.12.15.4',
    '2026.12.01.1',
  ]
  assert.deepEqual(oneADay(published), ['2026.12.29.10', '2026.12.28.1', '2026.12.16.3'])
  assert.deepEqual(oneADay([]), [])
})

test('retirement or omission blocks deployment while a protected client needs the API', () => {
  const other = CLIENT_API_VERSION - 1
  const limited = { supported: [CLIENT_API_VERSION], retired: [] }
  const client = { ...releases[0], apiMajor: other }
  const latest = releases.slice(2).map(r => ({ ...r, apiMajor: CLIENT_API_VERSION }))
  const records = [client, ...latest]
  const published = records.map(r => r.version).reverse()
  assert.doesNotThrow(() => protectedClients(published, records, {}, limited))
  assert.throws(
    () => protectedClients(published, records, { rollback: [client.version] }, limited),
    /needs API/
  )
  assert.throws(
    () => protectedClients(published.slice(1), records, {}, { ...policy, retired: [other] }),
    /needs API/
  )
  assert.throws(
    () => protectedClients(published, records, {}, { supported: [other], retired: [] }),
    /Candidate client/
  )
})

test('a client of an API that was let go is not protected, and its local IndexedDB database still is', () => {
  const v2 = { supported: [2], retired: [1] }
  const candidate = { apiMajor: 2, indexedDB: { oldestUpgradable: 14, version: 17 } }
  const of = (count: number, letGo?: number[], from = candidate) =>
    protectedClients(versions.slice(-count), releases, { letGo }, v2, from).map(r => r.version)
  assert.deepEqual(of(2, [1]), [])
  assert.deepEqual(of(3, [1]), [releases[2].version])
  assert.deepEqual(of(4, [1]), [releases[3].version, releases[2].version])
  assert.throws(() => of(3), /needs API v1/)
  const shorter = { ...candidate, indexedDB: { oldestUpgradable: 15, version: 17 } }
  assert.throws(() => of(2, [1], shorter), /excludes part/)
})

test('what the Worker retires is what was let go, and never what this client calls', () => {
  assert.deepEqual(deployedApiVersions.retired, LET_GO)
  assert.equal(LET_GO.includes(CLIENT_API_VERSION), false)
  assert.equal(majorOf({ paths: { '/api/compatibility': {}, '/api/account': {} } }), 1)
  assert.equal(majorOf({ paths: { '/api/compatibility': {}, '/api/v2/account': {} } }), 2)
})

test('missing history, orphan publications and unpublished rollback targets fail closed', () => {
  assert.throws(
    () => protectedClients([], releases, {}, policy),
    /Missing published client history/
  )
  assert.throws(
    () => protectedClients(versions, releases.slice(0, 3), {}, policy),
    /Missing published client record/
  )
  assert.throws(
    () => protectedClients(versions.slice(0, 2), releases, { rollback: [versions[2]] }, policy),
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
    return protectedClients(published, history, {}, v2, candidate)
  }
  assert.deepEqual(check({ oldestUpgradable: 14, version: 18 }), [...recent].reverse())
  assert.throws(() => check({ oldestUpgradable: 13, version: 17 }), /2026\.12\.01\.1.*v13/)
  assert.throws(() => check({ oldestUpgradable: 14, version: 19 }), /2026\.12\.01\.1.*v19/)
  assert.throws(() => protectedClients(versions, recent, {}, v2, candidate), /Missing published/)
})

test('checks published schema ranges, ignoring reservations that never shipped', () => {
  const reserved = { ...releases[0], indexedDB: { oldestUpgradable: 14, version: 99 } }
  assert.doesNotThrow(() =>
    protectedClients(versions.slice(0, 3), [reserved, ...releases.slice(1)], {}, policy)
  )
  for (const indexedDB of [
    { oldestUpgradable: 0, version: 17 },
    { oldestUpgradable: 16, version: 15 },
    { oldestUpgradable: 14, version: 16.5 },
    { oldestUpgradable: NaN, version: 17 },
  ]) {
    const invalid = { ...releases[0], indexedDB }
    assert.throws(
      () => protectedClients(versions, [invalid, ...releases.slice(1)], {}, policy),
      /invalid local IndexedDB/
    )
    assert.throws(
      () => protectedClients(versions, releases, {}, policy, invalid),
      /Candidate client has an invalid/
    )
  }
})

test('Beta publications do not displace either Stable client or a rollback target', () => {
  const [beta, next, stable, previous] = versions
  const channels = { beta, stable, previous }
  const select = (published: string[]) =>
    protectedClients(published, releases, { channels, rollback: [next, stable] }, policy).map(
      r => r.version
    )
  assert.deepEqual(select(versions), [beta, stable, previous, next])
  assert.deepEqual(select([next, beta, stable, previous]), [beta, stable, previous, next])
  // Promoting the same build as Beta still keeps the last distinct Stable.
  const promoted = { beta, stable: beta, previous: stable }
  assert.deepEqual(protectedClients(versions, releases, { channels: promoted }, policy), [
    releases[3],
    releases[1],
  ])
  const retired = { supported: [2], retired: [1] }
  const candidate = { apiMajor: 2, indexedDB: releases[3].indexedDB }
  assert.throws(
    () => protectedClients(versions, releases, { channels: promoted }, retired, candidate),
    /needs API v1/
  )
  const later = { beta, stable: beta, previous: next }
  assert.doesNotThrow(() =>
    protectedClients(versions, releases, { channels: later }, retired, candidate)
  )
  assert.throws(
    () =>
      protectedClients(
        versions,
        releases,
        { channels: later, rollback: [stable] },
        retired,
        candidate
      ),
    /needs API v1/
  )
})

test('rejects unpublished channel targets, repeated Stable builds and incompatible direct upgrades', () => {
  const [beta, stable, previous] = versions
  const check = (records: typeof releases, prior = previous) =>
    protectedClients(versions, records, { channels: { beta, stable, previous: prior } }, policy)
  assert.throws(() => check(releases, 'missing'), /Missing published/)
  assert.throws(() => check(releases, stable), /distinct Stable/)
  const withSchema = (release: number, version: number, oldestUpgradable = 14) => ({
    ...releases[release],
    indexedDB: { version, oldestUpgradable },
  })
  const downgrade = [...releases]
  downgrade[2] = withSchema(2, 16)
  assert.throws(() => check(downgrade), /cannot open/)
  const gap = [...releases]
  gap[1] = withSchema(1, 15)
  gap[2] = withSchema(2, 17, 16)
  assert.throws(() => check(gap), /cannot open/)
})
