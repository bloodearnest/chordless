// The answer at the top of the This device page (src/js/app/device-summary.ts)
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { type DeviceFacts, deviceSummary } from '../src/js/app/device-summary.ts'

const FINE: DeviceFacts = {
  known: true,
  offline: 'ready',
  update: 'current',
  storage: 'persistent',
  launch: 'kept',
  sync: 'synced',
}
const says = (facts: Partial<DeviceFacts>) => {
  const { state, look } = deviceSummary({ ...FINE, ...facts })
  return `${state} ${look}`
}

test('says nothing of how things are until everything has been asked', () => {
  assert.equal(says({ known: false, offline: 'none' }), 'checking none')
})

test('says it is ready when nothing stands in the way, and only of what is already here', () => {
  assert.equal(says({}), 'ready good')
  assert.match(deviceSummary(FINE).detail, /already on this device/)
  // What a browser does not say is not a problem to report, and nor is a first launch
  assert.equal(says({ storage: 'unknown', launch: 'unknown' }), 'ready good')
  assert.equal(says({ launch: 'first', update: 'failed' }), 'ready good')
  // Someone who has not signed in keeps their songs here alone, by choice
  assert.equal(says({ sync: 'signed-out' }), 'ready good')
})

test('an update that is ready does not stop it being ready', () => {
  assert.equal(says({ update: 'ready' }), 'ready good')
  assert.match(deviceSummary({ ...FINE, update: 'ready' }).detail, /update to load/)
})

test('says the worst thing first', () => {
  const all = {
    offline: 'none',
    launch: 'partial',
    update: 'retired',
    sync: 'waiting',
    storage: 'best-effort',
  }
  assert.equal(says(all), 'no-offline bad')
  assert.equal(says({ ...all, offline: 'not-yet' }), 'not-yet warn')
  assert.equal(says({ ...all, offline: 'ready' }), 'cleared bad')
  assert.equal(says({ ...all, offline: 'ready', launch: 'kept' }), 'retired warn')
  assert.equal(says({ sync: 'waiting', storage: 'best-effort' }), 'waiting warn')
  assert.equal(says({ sync: 'stale', storage: 'best-effort' }), 'behind warn')
  assert.equal(says({ sync: 'never' }), 'behind warn')
  assert.equal(says({ storage: 'best-effort' }), 'unprotected warn')
})
