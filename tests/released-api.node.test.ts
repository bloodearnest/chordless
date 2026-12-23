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
