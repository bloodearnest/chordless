import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, it } from 'node:test'
import { dataDir } from '../scripts/data-dir.ts'
import { gather, gatherLines } from '../scripts/gather-data-lib.ts'

let folder: string
const at = (name: string) => join(folder, name)
const put = (name: string, text: string) => {
  mkdirSync(dirname(at(name)), { recursive: true })
  writeFileSync(at(name), text)
}
const read = (name: string) => readFileSync(at(name), 'utf8')
beforeEach(() => {
  folder = realpathSync(mkdtempSync(join(tmpdir(), 'data-dir-')))
})
afterEach(() => rmSync(folder, { recursive: true, force: true }))

describe('the data folder', () => {
  const VM = 'incus_data /data virtiofs rw,relatime 0 0\n'

  it('is the one that is named, before any other', () => {
    assert.equal(dataDir({ CHORDLESS_DATA: '/a', AGENT_VM_DATA: '/b' }, VM, folder), '/a')
    assert.equal(dataDir({ AGENT_VM_DATA: '/b' }, '', folder), '/b')
  })

  it("is an agent VM's shared folder, when the session was not told of it", () => {
    assert.equal(dataDir({}, `/dev/sda / ext4 rw 0 0\n${VM}`, folder), '/data')
  })

  it("is the primary checkout's, from it and from a worktree, and not a /data of another kind", () => {
    const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd })
    git(folder, 'init', '-q', '-b', 'main', 'repo')
    const who = ['-c', 'user.email=a@b.c', '-c', 'user.name=a']
    git(at('repo'), ...who, 'commit', '-q', '--allow-empty', '-m', 'one')
    git(at('repo'), 'worktree', 'add', '-q', '-b', 'work', at('tree'))
    for (const tree of ['repo', 'tree'])
      assert.equal(dataDir({}, '/dev/sdb /data ext4 rw 0 0\n', at(tree)), at('repo/data'))
  })
})

describe('gathering what was kept elsewhere', () => {
  it('moves what is not there, and writes over nothing', () => {
    put('old/new.sql', 'new')
    put('old/r2/same', 'same')
    put('old/r2/other', 'mine')
    put('data/r2/same', 'same')
    put('data/r2/other', 'theirs')

    const said = gather(at('old'), at('data'), false)
    assert.deepEqual(said, { moved: 1, same: 1, left: [at('old/r2/other')] })
    assert.equal(existsSync(at('data/new.sql')), false)
    assert.equal(read('old/r2/same'), 'same')

    assert.deepEqual(gather(at('old'), at('data'), true), said)
    assert.equal(read('data/new.sql'), 'new')
    assert.equal(read('data/r2/other'), 'theirs')
    assert.equal(read('old/r2/other'), 'mine')
    assert.equal(existsSync(at('old/new.sql')), false)
    assert.equal(existsSync(at('old/r2/same')), false)
  })

  it('takes one file, and nothing at all', () => {
    put('test-export.zip', 'zip')
    assert.equal(gather(at('test-export.zip'), at('data/test-export.zip'), true).moved, 1)
    assert.equal(read('data/test-export.zip'), 'zip')
    assert.equal(existsSync(at('test-export.zip')), false)
    assert.deepEqual(gather(at('none'), at('data'), true), { moved: 0, same: 0, left: [] })
  })

  it('adds the lines of a log that are not in the other', () => {
    put('log', 'a\nb\n')
    put('data/log', 'b\nc\n')
    assert.deepEqual(gatherLines(at('log'), at('data/log'), true), { moved: 1, same: 1, left: [] })
    assert.equal(read('data/log'), 'b\nc\na\n')
    assert.equal(existsSync(at('log')), false)
  })
})
