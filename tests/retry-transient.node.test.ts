/**
 * scripts/ci/retry-transient.sh, which the deploy runs Cloudflare's commands through (docs/CI.md): a failure that goes away with
 * time is run again, one that would be the same again is not. On 2026-12-17 a deploy failed with Cloudflare's "binding DB of type d1
 * failed to generate. Please try again later [code: 10021]", the build good.
 */
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { test } from 'node:test'

/**
 * Run the script on a command that runs `outcomes` in turn: each says what it prints and its exit status, the last one for any
 * runs after. Says how many times it ran, what the script printed and how it ended.
 */
function run(outcomes: [message: string, status: number][], env: Record<string, string> = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'retry-'))
  const counter = join(dir, 'runs')
  writeFileSync(counter, '0')
  const command = join(dir, 'command.sh')
  writeFileSync(
    command,
    `#!/usr/bin/env bash
runs=$(( $(cat "${counter}") + 1 ))
echo $runs > "${counter}"
echo "arguments: $*"
case $runs in
${outcomes.map(([message, status], index) => `  ${index + 1}${index === outcomes.length - 1 ? '|*' : ''}) echo ${JSON.stringify(message)}; exit ${status} ;;`).join('\n')}
esac
`,
    { mode: 0o755 }
  )
  const done = spawnSync('bash', ['scripts/ci/retry-transient.sh', command, 'an argument'], {
    env: {
      ...process.env,
      PATH: `${resolve('tests/fixtures/record-sleep')}:${process.env.PATH}`,
      RETRY_PAUSE_SECONDS: '0',
      ...env,
    },
    encoding: 'utf8',
  })
  return {
    runs: Number(readFileSync(counter, 'utf8')),
    output: `${done.stdout}${done.stderr}`,
    status: done.status,
  }
}

const CLOUDFLARE =
  'A request to the Cloudflare API (/accounts/1/workers/scripts/chordless/versions) failed. binding DB of type d1 failed to generate. Please try again later [code: 10021]'

test('a command that works is run once', () => {
  const { runs, output, status } = run([['deployed', 0]])
  assert.equal(status, 0)
  assert.equal(runs, 1)
  assert.match(output, /deployed/)
  assert.doesNotMatch(output, /::warning::/)
})

test('Cloudflare saying to try again later is run again, and what works the second time is good', () => {
  const { runs, output, status } = run([
    [CLOUDFLARE, 1],
    ['deployed', 0],
  ])
  assert.equal(status, 0)
  assert.equal(runs, 2)
  // (what failed is shown, and that it was run again is said)
  assert.match(output, /Please try again later \[code: 10021\]/)
  assert.match(output, /::warning::Attempt 1 of 3 failed for a reason that may pass \(exit 1\)/)
  assert.match(output, /deployed/)
})

test('it is run again as often as it is allowed, then fails with the command’s own status', () => {
  const { runs, output, status } = run([[CLOUDFLARE, 7]])
  assert.equal(status, 7)
  assert.equal(runs, 3)
  assert.match(output, /::error::Failed 3 times/)
  assert.equal(run([[CLOUDFLARE, 2]], { RETRY_ATTEMPTS: '2' }).runs, 2)
})

test('the pause grows with each time: the first, then twice that', () => {
  const { output } = run([[CLOUDFLARE, 1]], { RETRY_PAUSE_SECONDS: '1' })
  assert.deepEqual(
    [...output.matchAll(/requested-sleep=(.*)/g)].map(match => match[1]),
    ['1', '2']
  )
  assert.match(output, /Attempt 1 of 3 failed.*trying again in 1s/)
  assert.match(output, /Attempt 2 of 3 failed.*trying again in 2s/)
})

test('a failure that would be the same again is not run again', () => {
  for (const message of [
    'The Cloudflare API token is missing: set CLOUDFLARE_API_TOKEN',
    'X [ERROR] The expected binding "DB" is not in wrangler.toml',
    '✘ 2 tests failed',
  ]) {
    const { runs, status, output } = run([[message, 3]])
    assert.equal(status, 3, message)
    assert.equal(runs, 1, message)
    assert.doesNotMatch(output, /::warning::|::error::/)
  }
})

test('the other things that go away with time are run again', () => {
  for (const message of [
    '503 Service Unavailable',
    'Internal Server Error',
    'fetch failed',
    'Error: read ECONNRESET',
    'ETIMEDOUT',
    'Bad Gateway',
    'getaddrinfo EAI_AGAIN api.cloudflare.com',
    'Too many requests',
  ]) {
    const { runs, status } = run([
      [message, 1],
      ['ok', 0],
    ])
    assert.equal(status, 0, message)
    assert.equal(runs, 2, message)
  }
})

test('its arguments reach the command, and its output is shown as it is', () => {
  const { output } = run([['hello from the command', 0]])
  assert.match(output, /arguments: an argument/)
  assert.match(output, /hello from the command/)
})
