/** scripts/ci/migrations-changed.sh: whether a deploy of the build that is live has a migration to apply (docs/MIGRATIONS.md) */
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { test } from 'node:test'

const SCRIPT = resolve('scripts/ci/migrations-changed.sh')

test('a migration since the live build’s commit is to be applied, and so where the commit is not known', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'migrations-changed-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  // (git's own variables, set where a hook runs the tests, would have it look at this repository)
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_'))
  )
  const git = (...args: string[]) =>
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], {
      cwd: dir,
      env,
      encoding: 'utf8',
    }).trim()
  const commit = (file: string) => {
    writeFileSync(join(dir, file), file)
    git('add', '-A')
    git('commit', '-qm', file)
    return git('rev-parse', 'HEAD')
  }
  git('init', '-q')
  mkdirSync(join(dir, 'migrations'))
  const first = commit('migrations/0001.sql')
  commit('notes.md')

  let live: string
  const server = createServer((_, response) => response.end(live))
  await new Promise<void>(done => server.listen(0, '127.0.0.1', done))
  t.after(() => server.close())
  const site = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  const said = (answer: string) => {
    live = answer
    return new Promise<string>((done, fail) => {
      const run = spawn('bash', [SCRIPT, site], { cwd: dir, env })
      let out = ''
      run.stdout.on('data', data => {
        out += data
      })
      run.on('error', fail).on('close', () => done(out.trim()))
    })
  }
  const from = (sha: string) => JSON.stringify({ hash: 'h', client: { commit: sha } })

  assert.equal(await said(from(first)), 'false', 'only notes since')
  const second = commit('migrations/0002.sql')
  assert.equal(await said(from(first)), 'true')
  assert.equal(await said(from(second)), 'false')
  for (const unknown of ['{"hash":"h"}', 'not JSON', from('f'.repeat(40)), from('--help')])
    assert.equal(await said(unknown), 'true', unknown)
})
