import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, beforeEach, describe, it } from 'node:test'

// scripts/require-ci.sh: the hook that refuses a push or a pull request until `just ci` has passed on the commit
const hook = resolve(import.meta.dirname, '../scripts/require-ci.sh')

describe('require-ci hook', () => {
  let repo: string
  const git = (...args: string[]) =>
    spawnSync('git', args, { cwd: repo, encoding: 'utf8' }).stdout.trim()
  const commit = (file: string) => {
    mkdirSync(join(repo, file, '..'), { recursive: true })
    writeFileSync(join(repo, file), String(Math.random()))
    git('add', '.')
    git('commit', '-qm', file)
  }
  const ask = (command: string) =>
    spawnSync(hook, {
      cwd: repo,
      encoding: 'utf8',
      input: JSON.stringify({ tool_input: { command } }),
    })
  const stamp = () => join(git('rev-parse', '--absolute-git-dir'), 'ci-passed')

  beforeEach(() => {
    repo = mkdtempSync(join(tmpdir(), 'require-ci-'))
    git('init', '-q', '-b', 'main')
    git('config', 'user.email', 'a@b.c')
    git('config', 'user.name', 'a')
    commit('README.md')
    // (what the branch is compared with)
    git('update-ref', 'refs/remotes/origin/main', 'HEAD')
    git('checkout', '-q', '-b', 'work')
  })
  afterEach(() => rmSync(repo, { recursive: true, force: true }))

  it('lets through what is not a push or a pull request, or only says the words', () => {
    commit('src/a.ts')
    for (const command of [
      'git status',
      'git log --oneline',
      'echo "git push"',
      "grep 'gh pr create' docs/CI.md",
      'ls',
      'gh pr view 5',
    ])
      assert.equal(ask(command).status, 0, command)
  })

  it('refuses a push and a pull request of code that has not passed, and says why', () => {
    commit('src/a.ts')
    for (const command of [
      'git push origin work',
      'git push --force-with-lease origin work',
      'git -C /x push',
      'cd x && git push -u origin work',
      'just format; git push',
      'gh pr create --title t',
    ]) {
      const answer = ask(command)
      assert.equal(answer.status, 2, command)
      assert.match(answer.stderr, /just ci/)
    }
  })

  it('lets a commit through once it has passed, and not the next one', () => {
    commit('src/a.ts')
    writeFileSync(stamp(), git('rev-parse', 'HEAD'))
    assert.equal(ask('git push origin work').status, 0)
    commit('src/b.ts')
    assert.equal(ask('git push origin work').status, 2)
  })

  it('lets through a change that is only notes or settings of the repository', () => {
    commit('docs/a.md')
    commit('NOTES.md')
    commit('TODO')
    commit('.github/workflows/x.yml')
    assert.equal(ask('git push origin work').status, 0)
    commit('docs/sub/b.ts')
    assert.equal(ask('git push origin work').status, 0)
    // (but a Markdown file in a folder may be shipped)
    commit('src/readme.md')
    assert.equal(ask('git push origin work').status, 2)
  })

  it('does not stand in the way where there is no repository', () => {
    const outside = mkdtempSync(join(tmpdir(), 'require-ci-no-'))
    try {
      const answer = spawnSync(hook, {
        cwd: outside,
        encoding: 'utf8',
        input: JSON.stringify({ tool_input: { command: 'git push' } }),
      })
      assert.equal(answer.status, 0)
    } finally {
      rmSync(outside, { recursive: true, force: true })
    }
  })
})
