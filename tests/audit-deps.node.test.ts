/**
 * `scripts/audit-deps.sh` tries `npm audit signatures` again when the registry's answer cannot be read (FETCH_ERROR), and
 * only then: a wrong signature fails at once, and a registry that never answers fails in the end. Run here with an `npm`
 * of its own, which answers as each test says, so that nothing is fetched.
 */
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

const SCRIPT = new URL('../scripts/audit-deps.sh', import.meta.url).pathname

/** Run the script with an `npm` that answers with each of `answers` in turn (the last again, after that): [exit code, text] */
function run(answers: [number, string][], attempts = '4') {
  const dir = mkdtempSync(join(tmpdir(), 'audit-deps-'))
  const calls = join(dir, 'calls')
  writeFileSync(calls, '')
  const script = ['#!/usr/bin/env bash', `echo x >> '${calls}'`, `n=$(wc -l < '${calls}')`]
  answers.forEach(([code, text], index) => {
    const last = index === answers.length - 1
    script.push(
      `if [ "$n" -${last ? 'ge' : 'eq'} ${index + 1} ]; then echo '${text}'; exit ${code}; fi`
    )
  })
  writeFileSync(join(dir, 'npm'), `${script.join('\n')}\n`)
  chmodSync(join(dir, 'npm'), 0o755)
  const result = spawnSync('bash', [SCRIPT], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${dir}:${process.env.PATH}`, AUDIT_SIGNATURES_ATTEMPTS: attempts, AUDIT_SIGNATURES_DELAY: '0' }, // biome-ignore format: one line
  })
  return { status: result.status, calls: readFileSync(calls, 'utf8').split('\n').filter(Boolean).length, output: result.stdout + result.stderr } // biome-ignore format: one line
}

const FETCH = 'npm error code FETCH_ERROR'

test('signatures that check out are asked for once', () => {
  const result = run([[0, 'audited 1 package']])
  assert.equal(result.status, 0)
  assert.equal(result.calls, 1)
})

test('a registry answer that npm cannot read is tried again, and a later good answer passes', () => {
  const result = run([
    [1, FETCH],
    [1, FETCH],
    [0, 'audited 1 package'],
  ])
  assert.equal(result.status, 0, result.output)
  assert.equal(result.calls, 3)
})

test('a wrong signature fails at once, and is not tried again', () => {
  const result = run([
    [1, 'npm error 1 package has an invalid registry signature'],
    [0, 'ok'],
  ])
  assert.equal(result.status, 1)
  assert.equal(result.calls, 1)
})

test('a registry that never answers fails, after the attempts there are', () => {
  const result = run([[1, FETCH]], '3')
  assert.equal(result.status, 1)
  assert.equal(result.calls, 3)
  assert.match(result.output, /could not be checked/)
})
