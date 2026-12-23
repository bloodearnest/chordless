import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import test from 'node:test'
import { allocate, groupNotes } from '../scripts/client-release.ts'

const client = {
  buildId: 'a'.repeat(64),
  apiMajor: 1,
  indexedDB: { version: 17, oldestUpgradable: 14 },
}

test('CalVer counts distinct clients in UTC, across gaps, midnight and retries', () => {
  const day = new Date('2026-12-23T23:59:59Z')
  const next = new Date('2026-12-23T19:00:00-05:00')
  const first = allocate(client, [], 'a', day)
  assert.equal(first.version, '2026.12.23.1')
  const other = { ...client, buildId: 'b'.repeat(64) }
  const second = allocate(other, [first], 'b', day)
  assert.equal(second.version, '2026.12.23.2')
  assert.equal(allocate(client, [second, first], 'c', next), first)
  assert.equal(allocate(other, [first], 'd', next).version, '2026.12.24.1')
  assert.equal(
    allocate(other, [{ ...first, version: '2026.12.23.10' }, first], 'e', day).version,
    '2026.12.23.11'
  )
})

test('a fresh deploy checkout reuses a durable release tag and stamps the same shell and manifest', () => {
  const root = mkdtempSync(join(tmpdir(), 'client-release-'))
  const remote = join(root, 'origin.git')
  const script = resolve('scripts/client-release.ts')
  const git = (cwd: string, ...args: string[]) =>
    execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
  try {
    git(root, 'init', '--bare', '--initial-branch=fixture', remote)
    const run = (name: string, buildId: string, mode = 'deploy') => {
      git(root, 'clone', remote, name)
      const cwd = join(root, name)
      mkdirSync(join(cwd, 'release-notes'), { recursive: true })
      writeFileSync(join(cwd, 'release-notes', `${name}.md`), `## Fixed\n\nNotes for ${name}`)
      if (name === 'first')
        writeFileSync(join(cwd, 'release-notes', 'reverted.md'), '## New\n\nReverted')
      if (name === 'retry') rmSync(join(cwd, 'release-notes', 'reverted.md'))
      git(cwd, 'add', 'release-notes')
      git(
        cwd,
        '-c',
        'user.name=Test',
        '-c',
        'user.email=test@example.org',
        'commit',
        '--allow-empty',
        '-m',
        name
      )
      git(cwd, 'push', 'origin', 'HEAD')
      const preview = execFileSync(process.execPath, [script, 'notes'], {
        cwd,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
      }).trim()
      const dir = join(cwd, 'dist/client')
      mkdirSync(dir, { recursive: true })
      writeFileSync(join(dir, 'index.html'), '<html><head></head></html>')
      writeFileSync(
        join(dir, 'version.json'),
        JSON.stringify({ hash: name, client: { ...client, buildId } })
      )
      const version = execFileSync(process.execPath, [script, mode], {
        cwd,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
      }).trim()
      const manifest = JSON.parse(readFileSync(join(dir, 'version.json'), 'utf8'))
      assert.equal(manifest.hash, name)
      assert.equal(manifest.client.version, version)
      assert.equal(manifest.client.buildId, buildId)
      assert.ok(
        readFileSync(join(dir, 'index.html'), 'utf8').includes(`content="${version} ${buildId}"`)
      )
      if (name === 'retry' || name === 'second') {
        for (let i = 0; i < 2; i++)
          execFileSync(process.execPath, [script, 'published'], { cwd, stdio: 'pipe' })
        assert.equal(
          git(cwd, 'tag', '--list', '--format=%(contents)', `published/${version}`),
          `Chordless ${version}\n\n${preview}`
        )
      }
      return manifest.client
    }
    run('preview', client.buildId, 'preview')
    assert.equal(git(remote, 'tag', '--list'), '')
    const first = run('first', client.buildId)
    assert.equal(git(remote, 'tag', '--list', 'published/*'), '')
    assert.deepEqual(run('retry', client.buildId), first)
    const notes = (version: string) =>
      git(remote, 'tag', '--list', '--format=%(contents)', 'published/' + version)
    assert.ok(notes(first.version).includes('Chordless ' + first.version))
    assert.equal(
      notes(first.version),
      `Chordless ${first.version}\n\n## Fixed\n\n- Notes for first\n- Notes for preview\n- Notes for retry`
    )
    const second = run('second', 'b'.repeat(64))
    assert.notEqual(first.version, second.version)
    assert.equal(git(remote, 'tag', '--list').split('\n').length, 4)
    assert.equal(
      notes(second.version),
      `Chordless ${second.version}\n\n## Fixed\n\n- Notes for second`
    )
    assert.equal(git(remote, 'rev-parse', `client/${first.version}^{}`), first.commit)
  } finally {
    rmSync(root, { force: true, recursive: true })
  }
})

test('release notes group wrapped entries by category and omit empty sections', () => {
  assert.equal(groupNotes([]), '')
  const entry = (text: string) => ({ file: 'release-notes/example.md', text })
  assert.equal(
    groupNotes([
      entry('## Fixed\n\nOne fix.'),
      entry('## New\r\n\r\nA wrapped\r\nentry.'),
      entry('## Fixed\nAnother fix.'),
    ]),
    '## New\n\n- A wrapped entry.\n\n## Fixed\n\n- One fix.\n- Another fix.'
  )
  for (const bad of [
    '',
    'New\nTitle',
    '## Improved',
    '## Other\nText',
    '## New\nFirst\n\nSecond',
    '## New\nFirst\n## Fixed\nSecond',
  ])
    assert.throws(() => groupNotes([entry(bad)]), /example.md/)
})

test('a Stable draft spans skipped releases and stops at the selected publication', () => {
  const cwd = mkdtempSync(join(tmpdir(), 'stable-draft-'))
  const git = (...args: string[]) =>
    execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.org', ...args], {
      cwd,
      stdio: 'pipe',
    })
  const version = (n: number) => `2026.12.23.${n}`
  const draft = (from: number, to: number) =>
    execFileSync(
      process.execPath,
      [resolve('scripts/client-release.ts'), 'draft', version(from), version(to)],
      { cwd, encoding: 'utf8', stdio: 'pipe' }
    ).trim()
  const commit = (n: number) => {
    git('add', '-A')
    git('commit', '--allow-empty', '-m', `Change (#${n})`)
    git('tag', '-a', `published/${version(n)}`, '-m', 'Published')
  }
  try {
    git('init', '--initial-branch=fixture')
    const dir = join(cwd, 'release-notes')
    mkdirSync(dir)
    writeFileSync(join(dir, 'previous.md'), '## New\nAlready shipped.')
    commit(1)
    writeFileSync(join(dir, 'reverted.md'), '## Fixed\nReverted.')
    writeFileSync(join(dir, 'keep.md'), '## Improved\nStill here.')
    commit(2)
    rmSync(join(dir, 'reverted.md'))
    commit(3)
    commit(4)
    writeFileSync(join(dir, 'keep.md'), '## Improved\nLater edit.')
    commit(5)
    git('tag', '-a', `client/${version(6)}`, '-m', 'Reserved')
    const result = draft(1, 4)
    assert.match(result, /## Improved\n\n- Still here\./)
    assert.deepEqual(result.match(/#\d+/g), ['#2', '#3', '#4'])
    assert.doesNotMatch(result, /Already shipped|Reverted|Later edit/)
    assert.equal(draft(4, 4), 'No changes since the previous release.')
    assert.throws(() => draft(4, 1), /does not descend/)
    assert.throws(() => draft(1, 6), /Expected a published client/)
  } finally {
    rmSync(cwd, { recursive: true, force: true })
  }
})
