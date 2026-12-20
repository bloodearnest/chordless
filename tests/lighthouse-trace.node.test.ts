import assert from 'node:assert/strict'
import { test } from 'node:test'
import { lighthouseTrace } from '../scripts/lighthouse-trace.ts'

const samples = [91, 95, 93].map((score, i) => ({
  start: 1700000000001 + i * 1000,
  end: 1700000000801 + i * 1000,
  metrics: { score, lcp_ms: 3100 + i, cls: 0, tbt_ms: 12 },
}))

test('one Lighthouse trace holds the medians and three timed runs, without environment secrets', () => {
  const trace = lighthouseTrace(samples, samples[2].metrics, 'warn', {
    AFTER_DEPLOY: 'true',
    GITHUB_EVENT_NAME: 'schedule',
    GITHUB_SHA: 'abc',
    GITHUB_RUN_ID: '42',
    HONEYCOMB_INGEST_KEY: 'never-in-the-report',
  })
  const resource = trace.resourceSpans[0]
  const [root, ...runs] = resource.scopeSpans[0].spans
  assert.equal(root.name, 'chordless.lighthouse')
  assert.match(root.traceId, /^[a-f0-9]{32}$/)
  assert.equal(root.startTimeUnixNano, '1700000000001000000')
  assert.equal(root.endTimeUnixNano, '1700000002801000000')
  assert.equal(runs.length, 3)
  assert.equal(new Set([root, ...runs].map(span => span.spanId)).size, 4)
  for (const [i, run] of runs.entries()) {
    assert.equal(run.traceId, root.traceId)
    assert.ok('parentSpanId' in run && run.parentSpanId === root.spanId)
    assert.deepEqual(run.attributes.find(a => a.key === 'chordless.lighthouse.score')?.value, {
      doubleValue: samples[i].metrics.score,
    })
  }
  assert.deepEqual(root.attributes.find(a => a.key === 'chordless.lighthouse.score')?.value, {
    doubleValue: 93,
  })
  assert.deepEqual(
    resource.resource.attributes.find(a => a.key === 'chordless.lighthouse.trigger')?.value,
    { stringValue: 'deploy' }
  )
  assert.doesNotMatch(JSON.stringify(trace), /never-in-the-report/)
})

test('the daily measurement records its trigger and budget result', () => {
  const resource = lighthouseTrace(samples, samples[2].metrics, 'pass', {
    GITHUB_EVENT_NAME: 'schedule',
  }).resourceSpans[0]
  const root = resource.scopeSpans[0].spans[0]
  assert.deepEqual(root.attributes.find(a => a.key === 'chordless.lighthouse.result')?.value, {
    stringValue: 'pass',
  })
  assert.deepEqual(
    resource.resource.attributes.find(a => a.key === 'chordless.lighthouse.trigger')?.value,
    { stringValue: 'schedule' }
  )
})
