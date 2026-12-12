/**
 * `scripts/audit-deps.sh` tries `npm audit signatures` again when the registry's answer cannot be read (FETCH_ERROR), and
 * only then: a wrong signature fails at once, and a registry that never answers fails in the end. Run here with an `npm`
 * of its own, which answers as each test says, so that nothing is fetched.
 */
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { chmodSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

const SCRIPT = new URL('../scripts/audit-deps.sh', import.meta.url).pathname

/** Run the script with an `npm` that answers with each of `answers` in turn (the last again, after that): [exit code, text] */
function run(answers: [number, string][], attempts = '4', stampFile?: string) {
  const dir = mkdtempSync(join(tmpdir(), 'audit-deps-'))
  // (a stamp of its own, so that a test never reads or writes the one a developer's lint leaves)
  const stamp = stampFile ?? join(dir, 'stamp', 'verified')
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
    env: { ...process.env, PATH: `${dir}:${process.env.PATH}`, AUDIT_SIGNATURES_ATTEMPTS: attempts, AUDIT_SIGNATURES_DELAY: '0', AUDIT_SIGNATURES_STAMP: stamp }, // biome-ignore format: one line
  })
  return { stamp, status: result.status, calls: readFileSync(calls, 'utf8').split('\n').filter(Boolean).length, output: result.stdout + result.stderr } // biome-ignore format: one line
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

/** The hash the script stamps: of the lockfile as it is */
const lockfileHash = () =>
  createHash('sha256')
    .update(readFileSync(new URL('../package-lock.json', import.meta.url)))
    .digest('hex')

test('a pass is remembered for the lockfile it was for, and the registry is not asked again', () => {
  const first = run([[0, 'audited 1 package']])
  assert.equal(first.status, 0)
  assert.equal(readFileSync(first.stamp, 'utf8'), lockfileHash())
  // (the registry answers `OK` to everything, as it has to GitHub's runners: with the stamp there is nothing to ask it)
  const second = run([[1, FETCH]], '4', first.stamp)
  assert.equal(second.status, 0, second.output)
  assert.equal(second.calls, 0)
  assert.match(second.output, /verified before/)
})

test('a stamp of another lockfile is not a pass, and is replaced by one', () => {
  const dir = mkdtempSync(join(tmpdir(), 'audit-deps-stamp-'))
  const stamp = join(dir, 'verified')
  writeFileSync(stamp, 'the hash of some other package-lock.json')
  const result = run([[0, 'audited 1 package']], '4', stamp)
  assert.equal(result.status, 0)
  assert.equal(result.calls, 1, 'it is checked in full')
  assert.equal(readFileSync(stamp, 'utf8'), lockfileHash())
})

test('a check that fails leaves no stamp, and an old one is not made good by it', () => {
  const wrong = run([[1, 'npm error 1 package has an invalid registry signature']])
  assert.equal(wrong.status, 1)
  assert.equal(existsSync(wrong.stamp), false, 'a wrong signature is not remembered')
  const never = run([[1, FETCH]], '2')
  assert.equal(never.status, 1)
  assert.equal(existsSync(never.stamp), false, 'nor is a registry that did not answer')
})
