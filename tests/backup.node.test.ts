import assert from 'node:assert/strict'
import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import {
  type BackupDeps,
  etagOf,
  heldOnDisk,
  kindOf,
  type Listed,
  listEverything,
  mirror,
  mirrorPath,
  missingReferences,
  waitingWhenLimited,
  writePrivate,
} from '../scripts/backup-lib.ts'

const bytes = (text: string) => new TextEncoder().encode(text)
const object = (key: string, text: string, etag = etagOf(bytes(text))): Listed => ({
  key,
  etag,
  size: bytes(text).byteLength,
})

test('the whole bucket is listed, following the cursor to the end', async () => {
  const pages = new Map<string | null, { objects: Listed[]; next: string | null }>([
    [null, { objects: [object('a', '1'), object('b', '22')], next: 'c1' }],
    ['c1', { objects: [object('c', '333')], next: 'c2' }],
    ['c2', { objects: [], next: null }],
  ])
  const asked: (string | null)[] = []
  const all = await listEverything({
    page: async cursor => {
      asked.push(cursor)
      return pages.get(cursor) as { objects: Listed[]; next: string | null }
    },
  })
  assert.deepEqual(
    all.map(each => each.key),
    ['a', 'b', 'c']
  )
  assert.deepEqual(asked, [null, 'c1', 'c2'])
})

test('a key is kept under the mirror, and nothing is written outside it', () => {
  const root = mkdtempSync(join(tmpdir(), 'mirror-'))
  try {
    assert.equal(
      mirrorPath(root, 'library/a/songs/b/c.json'),
      join(root, 'library/a/songs/b/c.json')
    )
    assert.throws(() => mirrorPath(root, '../escape'), /Not a key to keep/)
    assert.throws(() => mirrorPath(root, '/etc/passwd'), /Not a key to keep/)
    assert.throws(() => mirrorPath(root, 'a/../../x'), /Not a key to keep/)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('the mirror saves what is new, leaves what is the same, and keeps what changed beside the new one', async () => {
  const root = mkdtempSync(join(tmpdir(), 'mirror-'))
  try {
    const data = new Map<string, string>([
      ['library/l/pads/p/C.mp3', 'one'],
      ['library/l/songs/s/h.json', '{"a":1}'],
    ])
    const listed = (): Listed[] => [...data].map(([key, text]) => object(key, text))
    const deps = (): BackupDeps => ({
      page: async () => ({ objects: listed(), next: null }),
      fetch: async key => bytes(data.get(key) as string),
      held: heldOnDisk(root),
    })
    const first = await mirror(root, listed(), deps())
    assert.deepEqual(
      { ...first, bytes: undefined },
      { listed: 2, saved: 2, unchanged: 0, replaced: 0, bytes: undefined, failed: [] }
    )
    // (readable by its owner alone)
    assert.equal(statSync(join(root, 'library/l/songs/s/h.json')).mode & 0o077, 0)

    // nothing changed: nothing fetched
    const again = await mirror(root, listed(), {
      ...deps(),
      fetch: async () => {
        throw new Error('fetched')
      },
    })
    assert.deepEqual(
      { saved: again.saved, unchanged: again.unchanged, failed: again.failed.length },
      { saved: 0, unchanged: 2, failed: 0 }
    )

    // a pad is replaced: the old one is kept
    data.set('library/l/pads/p/C.mp3', 'two-longer')
    const changed = await mirror(root, listed(), deps())
    assert.equal(changed.replaced, 1)
    assert.equal(readFileSync(join(root, 'library/l/pads/p/C.mp3'), 'utf8'), 'two-longer')
    assert.equal(
      readFileSync(join(root, `library/l/pads/p/C.mp3.replaced-${etagOf(bytes('one'))}`), 'utf8'),
      'one'
    )

    // another worktree's run, begun before that one ended, does the same: the old one is still kept
    const raced = await mirror(root, listed(), {
      ...deps(),
      held: key => (key.endsWith('C.mp3') ? etagOf(bytes('one')) : deps().held(key)),
    })
    assert.deepEqual(raced.failed, [])
    assert.equal(readFileSync(join(root, 'library/l/pads/p/C.mp3'), 'utf8'), 'two-longer')
    assert.equal(
      readFileSync(join(root, `library/l/pads/p/C.mp3.replaced-${etagOf(bytes('one'))}`), 'utf8'),
      'one'
    )

    // an object that is no longer listed is not removed from the mirror
    data.delete('library/l/songs/s/h.json')
    await mirror(root, listed(), deps())
    assert.equal(readFileSync(join(root, 'library/l/songs/s/h.json'), 'utf8'), '{"a":1}')
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('an object that comes back the wrong size, or cannot be fetched, is reported and the rest carry on', async () => {
  const root = mkdtempSync(join(tmpdir(), 'mirror-'))
  try {
    const listed = [
      object('good', 'fine'),
      object('short', 'complete'),
      object('gone', 'x'),
      object('also-good', 'ok'),
    ]
    const report = await mirror(
      root,
      listed,
      {
        fetch: async key => {
          if (key === 'short') return bytes('cut')
          if (key === 'gone') throw new Error('Cloudflare 404')
          return bytes(key === 'good' ? 'fine' : 'ok')
        },
        held: () => null,
      },
      2
    )
    assert.equal(report.saved, 2)
    assert.deepEqual(report.failed.map(each => each.key).sort(), ['gone', 'short'])
    assert.match(
      report.failed.find(each => each.key === 'short')?.reason ?? '',
      /3 bytes, not the 8 listed/
    )
    assert.equal(existsSync(join(root, 'short')), false, 'a cut object is not kept as if whole')
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('a change that could not be fetched is fetched by the next run, even at the same size', async () => {
  const root = mkdtempSync(join(tmpdir(), 'mirror-'))
  try {
    const held = heldOnDisk(root)
    await mirror(root, [object('pad', 'old')], { fetch: async () => bytes('old'), held })
    const changed = [object('pad', 'new')]
    const failed = await mirror(root, changed, {
      fetch: async () => {
        throw new Error('Cloudflare 500')
      },
      held,
    })
    assert.equal(failed.failed.length, 1)
    assert.equal(readFileSync(join(root, 'pad'), 'utf8'), 'old', 'the old one is kept meanwhile')
    const next = await mirror(root, changed, { fetch: async () => bytes('new'), held })
    assert.equal(next.replaced, 1)
    assert.equal(readFileSync(join(root, 'pad'), 'utf8'), 'new')
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('a run that was stopped is carried on from: what it saved is not fetched again', async () => {
  const root = mkdtempSync(join(tmpdir(), 'mirror-'))
  try {
    const fetched: string[] = []
    const deps = {
      fetch: async (key: string) => {
        fetched.push(key)
        return bytes(key)
      },
      held: heldOnDisk(root),
    }
    await mirror(root, [object('a', 'a')], deps)
    // (stopped while writing the second)
    writeFileSync(join(root, 'b.part'), 'half')
    const report = await mirror(root, [object('a', 'a'), object('b', 'b')], deps)
    assert.deepEqual(fetched, ['a', 'b'])
    assert.deepEqual([report.saved, report.unchanged, report.replaced], [1, 1, 0])
    assert.deepEqual(readdirSync(root).sort(), ['a', 'b'])
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('bytes that are not the ones listed are not kept, at the right size or not', async () => {
  const root = mkdtempSync(join(tmpdir(), 'mirror-'))
  try {
    const report = await mirror(root, [object('a', 'right')], {
      fetch: async () => bytes('wrong'),
      held: heldOnDisk(root),
    })
    assert.match(report.failed[0].reason, /not the bytes that were listed/)
    assert.deepEqual(readdirSync(root), [])
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('an object put in parts, whose etag is not an MD5, is kept once and not replaced by itself', async () => {
  const root = mkdtempSync(join(tmpdir(), 'mirror-'))
  try {
    const listed = [object('big', 'same', `${etagOf(bytes('x'))}-2`)]
    const deps = { fetch: async () => bytes('same'), held: heldOnDisk(root) }
    assert.equal((await mirror(root, listed, deps)).saved, 1)
    assert.equal((await mirror(root, listed, deps)).unchanged, 1)
    assert.deepEqual(readdirSync(root), ['big'])
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('an object the database refers to that the bucket does not list is a gap in the backup', () => {
  const listed = [
    object('library/l/songs/a/h1.json', '1'),
    object('library/l/songs/b/h2.json', '2'),
  ]
  assert.deepEqual(
    missingReferences(listed, ['library/l/songs/a/h1.json', 'library/l/songs/c/h3.json']),
    ['library/l/songs/c/h3.json']
  )
  assert.deepEqual(missingReferences(listed, []), [])
})

test('what the objects are is told by where they are kept', () => {
  assert.equal(kindOf('library/L/song-pdfs/ccli-1234/9999-abc.pdf'), 'pdf')
  assert.equal(kindOf('library/L/staging/0123.pdf'), 'pdf')
  assert.equal(kindOf('library/L/pads/P/C#.mp3'), 'pad')
  assert.equal(kindOf('library/L/songs/S/0123abcd.json'), 'song')
  assert.equal(kindOf('shares/x/bundle.json'), 'other')
})

test('a file of people’s data is written readable by its owner alone', () => {
  const root = mkdtempSync(join(tmpdir(), 'mirror-'))
  try {
    writePrivate(join(root, 'a/b/manifest.json'), '[]')
    assert.equal(statSync(join(root, 'a/b/manifest.json')).mode & 0o077, 0)
    assert.equal(statSync(join(root, 'a/b')).mode & 0o077, 0)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

/** Cloudflare as `answers` says (a status, and the wait it asks for), on a clock that only waiting moves */
function limited(answers: (asked: number) => { status: number; wait?: string }) {
  const seen = { asked: 0, said: [] as number[], clock: 0 }
  const ask = waitingWhenLimited(
    async () => {
      const { status, wait } = answers(++seen.asked)
      return new Response('', { status, headers: wait ? { 'retry-after': wait } : {} })
    },
    {
      say: seconds => seen.said.push(seconds),
      now: () => seen.clock,
      // (requests that wait at the same time wait together: the clock moves once all of them are waiting)
      sleep: async ms => {
        const end = seen.clock + ms
        await new Promise(done => setImmediate(done))
        seen.clock = Math.max(seen.clock, end)
      },
    }
  )
  return { ask, seen }
}

test('at Cloudflare’s limit it waits as long as it is told, and asks again', async () => {
  const { ask, seen } = limited(asked =>
    asked === 1 ? { status: 429, wait: '120' } : { status: 200 }
  )
  assert.equal((await ask('x')).status, 200)
  assert.deepEqual(seen, { asked: 2, said: [120], clock: 120_000 })
})

test('requests under way together that reach the limit wait once, and say so once', async () => {
  const { ask, seen } = limited(asked =>
    asked <= 4 ? { status: 429, wait: '30' } : { status: 200 }
  )
  const answers = await Promise.all(['a', 'b', 'c', 'd'].map(url => ask(url)))
  assert.deepEqual(
    answers.map(answer => answer.status),
    [200, 200, 200, 200]
  )
  assert.deepEqual(seen, { asked: 8, said: [30], clock: 30_000 })
})

test('a limit that does not lift is waited out past its five minutes, then given as the answer', async () => {
  const { ask, seen } = limited(() => ({ status: 429, wait: '1' }))
  assert.equal((await ask('x')).status, 429)
  assert.ok(seen.clock > 300_000, `${seen.clock} ms`)
  assert.equal(seen.asked, 7)
})

test('any other answer is given at once', async () => {
  const { ask, seen } = limited(() => ({ status: 404 }))
  assert.equal((await ask('x')).status, 404)
  assert.deepEqual(seen, { asked: 1, said: [], clock: 0 })
})
