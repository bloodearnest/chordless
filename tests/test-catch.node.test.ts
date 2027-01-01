import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, beforeEach, describe, it } from 'node:test'

// scripts/test-catch.ts: one log of what the tests catch, whichever worktree it is added to from
const script = resolve(import.meta.dirname, '../scripts/test-catch.ts')

describe('the log of what the tests catch', () => {
  let folder: string
  const at = (name: string) => join(folder, name)
  const run = (cwd: string, command: string, ...args: string[]) =>
    spawnSync(command, args, {
      cwd,
      encoding: 'utf8',
      // (a data folder of its own: never the real log)
      env: { ...process.env, CHORDLESS_DATA: at('data') },
    })
  const log = (cwd: string, entry: unknown) =>
    run(cwd, process.execPath, script, typeof entry === 'string' ? entry : JSON.stringify(entry))
  const flaky = { suite: 'e2e', test: 'a › b', kind: 'flaky', summary: 'It was slow.' }

  beforeEach(() => {
    folder = realpathSync(mkdtempSync(join(tmpdir(), 'test-catch-')))
    run(folder, 'git', 'init', '-q', '-b', 'main', 'repo')
    const who = ['-c', 'user.email=a@b.c', '-c', 'user.name=a']
    run(at('repo'), 'git', ...who, 'commit', '-q', '--allow-empty', '-m', 'one')
    run(at('repo'), 'git', 'worktree', 'add', '-q', '-b', 'work', at('tree'))
  })
  afterEach(() => rmSync(folder, { recursive: true, force: true }))

  it('is one file for the primary checkout and a worktree', () => {
    assert.equal(log(at('repo'), { ...flaky, fix: '#1' }).status, 0)
    assert.equal(log(at('tree'), flaky).status, 0)
    const lines = readFileSync(at('data/test-catches.jsonl'), 'utf8').trim().split('\n')
    // (the branch, when no fix is named)
    assert.deepEqual(
      lines.map(line => JSON.parse(line).fix),
      ['#1', 'work']
    )
    assert.match(JSON.parse(lines[1]).date, /^\d{4}-\d\d-\d\d$/)
    assert.equal(run(at('tree'), 'git', 'status', '--porcelain').stdout, '')
  })

  it('says where the file is when given nothing', () => {
    const answer = run(at('tree'), process.execPath, script)
    assert.equal(resolve(answer.stdout.trim()), at('data/test-catches.jsonl'))
  })

  it('refuses what is not an entry, and says why', () => {
    for (const [entry, why] of [
      ['not json', /JSON object/],
      ['[]', /JSON object/],
      [{ ...flaky, suite: 'web' }, /"suite"/],
      [{ ...flaky, kind: 'bug' }, /"kind"/],
      [{ ...flaky, summary: '' }, /"summary"/],
      [{ ...flaky, kind: 'regression' }, /"caught_by"/],
    ] as const) {
      const answer = log(at('tree'), entry)
      assert.equal(answer.status, 1)
      assert.match(answer.stderr, why)
    }
    assert.equal(existsSync(at('data/test-catches.jsonl')), false)
  })
})
