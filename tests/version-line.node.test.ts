// The version as the About and This device pages say it (src/js/app/version-line.ts)
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { versionLine } from '../src/js/app/version-line.ts'

test('says which version, and when it was released if that is known', () => {
  assert.equal(versionLine(null), 'Version unknown')
  assert.equal(versionLine({ version: 'abc123', released: '' }), 'Version abc123')
  assert.equal(versionLine({ version: 'abc123', released: 'not a date' }), 'Version abc123')
  assert.match(
    versionLine({ version: 'abc123', released: '2026-10-12' }),
    /^Version abc123, released .*2026/
  )
})

test('gives the date of a numbered release as it was in UTC, wherever the device is', () => {
  const zone = process.env.TZ
  process.env.TZ = 'America/Los_Angeles'
  try {
    // (midnight UTC is the day before there)
    assert.match(
      versionLine({ version: '2026.12.23.3', buildId: 'a'.repeat(64), released: '2026-12-23' }),
      /^Version 2026\.12\.23\.3, released (23 December|December 23),? 2026$/
    )
  } finally {
    if (zone === undefined) delete process.env.TZ
    else process.env.TZ = zone
  }
})
