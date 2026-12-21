import assert from 'node:assert/strict'
import { test } from 'node:test'
import fc from 'fast-check'
import { writeMusicXml } from '../src/js/score-musicxml.ts'
import { renderScoreHere } from '../src/js/score-render-engine.ts'
import type { Env, SongBucket } from '../worker/src/env.ts'
import { signAccessToken } from '../worker/src/session-tokens.ts'
import { contractRequest } from './contract-request.ts'
import { d1Db } from './d1-db.ts'
import { measure as m, melodyOf } from './score-build.ts'
import { svgToPdf } from './score-svg-pdf.ts'

const key = () => Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64')

async function leadSheetFrom(first: string): Promise<ArrayBuffer> {
  const out = await renderScoreHere(
    writeMusicXml(
      melodyOf('Holy', [
        m(1, [`${first}:1:Ho-`, 'D4:1:ly', 'E4:1:is', 'F4:1:He'], { section: 'VERSE 1' }),
        m(2, ['G4:2:ho-', 'E4:1:ly', 'r:1'], { barline: 'final' }),
      ])
    )
  )
  assert.ok(out, 'Verovio engraved it')
  return svgToPdf(out.pages as string[])
}

test('an import stages a PDF: kept apart, read, private to who staged it, moved to the song, and swept when old', async () => {
  const { db, sql } = d1Db()
  const now = new Date().toISOString()
  for (const account of ['admin', 'writer', 'reader', 'other'])
    sql.prepare('INSERT INTO accounts (account_id, created_at) VALUES (?, ?)').run(account, now)
  sql
    .prepare(`INSERT INTO churches (church_id, name, country, city, licences, created_at, updated_at)
      VALUES ('church-a', 'Church', 'GB', 'York', '{}', ?, ?)`)
    .run(now, now)
  sql
    .prepare(
      "INSERT INTO libraries (library_id, church_id, created_at) VALUES ('lib-a', 'church-a', ?)"
    )
    .run(now)
  for (const [account, role] of [
    ['admin', 'admin'],
    ['writer', 'writer'],
    ['other', 'writer'],
    ['reader', 'reader'],
  ] as const)
    sql
      .prepare(
        'INSERT INTO church_members (church_id, account_id, role, joined_at) VALUES (?, ?, ?, ?)'
      )
      .run('church-a', account, role, now)
  sql
    .prepare(`INSERT INTO library_songs (library_id, song_uuid, song_id, title, is_default, modified_at)
      VALUES ('lib-a', 'song-1', 'ccli-1', 'A song', 1, ?)`)
    .run(now)

  const objects = new Map<
    string,
    { value: ArrayBuffer; meta?: Record<string, string>; uploaded: Date }
  >()
  const bucket: SongBucket = {
    async list({ prefix, limit }) {
      const keys = [...objects.keys()].filter(k => k.startsWith(prefix)).sort()
      return {
        objects: keys
          .slice(0, limit)
          .map(k => ({ key: k, size: 0, uploaded: objects.get(k)?.uploaded })),
      }
    },
    async get(objectKey) {
      const found = objects.get(objectKey)
      if (!found) return null
      return {
        text: async () => new TextDecoder().decode(found.value),
        arrayBuffer: async () => found.value,
        body: new Blob([found.value]).stream() as ReadableStream<Uint8Array>,
        customMetadata: found.meta,
      }
    },
    async put(objectKey, value, options) {
      objects.set(objectKey, {
        value: value as ArrayBuffer,
        meta: options?.customMetadata,
        uploaded: new Date(),
      })
    },
    async delete(keys) {
      for (const k of keys) objects.delete(k)
    },
  }
  const env = {
    DB: db,
    SONG_BUCKET: bucket,
    SESSION_SIGNING_KEY: key(),
    JWE_ENCRYPTION_KEY: key(),
    GOOGLE_CLIENT_ID: 'test.apps.googleusercontent.com',
    GOOGLE_CLIENT_SECRET: 'test-secret',
    ASSETS: { fetch: async () => new Response() },
  } satisfies Env
  const send = async (
    account: string | null,
    method: string,
    path: string,
    body?: ArrayBuffer,
    headers: Record<string, string> = { 'Content-Type': 'application/pdf' }
  ) =>
    contractRequest(
      new Request(`https://example.test${path}`, {
        method,
        headers: {
          ...(account === null
            ? {}
            : {
                Authorization: `Bearer ${await signAccessToken({ accountId: account, sessionId: 's', email: `${account}@example.com` }, env)}`,
              }),
          ...headers,
        },
        ...(body === undefined ? {} : { body }),
      }),
      env
    )
  const stagePath = '/api/libraries/lib-a/import/pdfs'
  const songPath = '/api/libraries/lib-a/songs/song-1/pdf'
  const staged = () => [...objects.keys()].filter(k => k.startsWith('library/lib-a/staging/'))
  const pdf = await leadSheetFrom('C4')

  // Who may stage: a writer does; a reader, a stranger and no one do not; and only a POST
  assert.equal((await send(null, 'POST', stagePath, pdf)).status, 401)
  assert.equal((await send('reader', 'POST', stagePath, pdf)).status, 403)
  assert.equal((await send('writer', 'GET', stagePath)).status, 404)
  assert.equal(
    (await send('writer', 'POST', `${stagePath}?name=${'x'.repeat(201)}`, pdf)).status,
    400
  )
  assert.equal(
    (await send('writer', 'POST', stagePath, pdf, { 'Content-Type': 'text/plain' })).status,
    415
  )
  assert.equal(
    (
      await send(
        'writer',
        'POST',
        stagePath,
        new TextEncoder().encode('hello').buffer as ArrayBuffer
      )
    ).status,
    400
  )
  assert.equal(objects.size, 0)

  // It is kept apart from the songs, and what is read from it comes back
  const answer = await send('writer', 'POST', `${stagePath}?name=Holy%20Holy.pdf`, pdf)
  assert.equal(answer.status, 200)
  assert.equal(answer.headers.get('Cache-Control'), 'private, no-store')
  const body = (await answer.json()) as {
    stageId: string
    sizeBytes: number
    musicxml: string
    text: { title: string; textTitle: string | null; key: string | null; ccli: string | null }
  }
  assert.equal(body.sizeBytes, pdf.byteLength)
  assert.match(body.musicxml, /<score-partwise/)
  assert.equal(typeof body.text.title, 'string')
  assert.deepEqual(staged(), [`library/lib-a/staging/${body.stageId}.pdf`])
  assert.equal(objects.get(staged()[0])?.meta?.importedBy, 'writer')

  // Only the account that staged it can use it: another member's, or a made-up one, is no PDF
  const take = (account: string, stage: string) =>
    send(account, 'PUT', `${songPath}?stage=${stage}`, undefined, {})
  assert.equal((await take('other', body.stageId)).status, 404)
  assert.equal((await take('writer', 'no-such-stage-id')).status, 404)
  assert.equal((await take('writer', '../escape')).status, 400)
  assert.equal(staged().length, 1)

  // It becomes the song's PDF, with nothing sent again, and what is read from it is the answer as before
  const moved = await take('writer', body.stageId)
  assert.equal(moved.status, 200)
  const kept = (await moved.json()) as { sizeBytes: number; musicxml: string }
  assert.equal(kept.sizeBytes, pdf.byteLength)
  assert.match(kept.musicxml, /<score-partwise/)
  assert.deepEqual(staged(), [])
  assert.deepEqual(
    new Uint8Array(await (await send('reader', 'GET', songPath)).arrayBuffer()),
    new Uint8Array(pdf)
  )
  // (and it cannot be taken twice)
  assert.equal((await take('writer', body.stageId)).status, 404)

  // A reader may not move one in, and a PDF sent in the body still works as it did
  assert.equal((await take('reader', 'whatever-it-is')).status, 403)
  assert.equal((await send('writer', 'PUT', songPath, pdf)).status, 200)

  // The staged PDFs nobody imported are swept, the next time one is staged
  const old = await send('writer', 'POST', stagePath, pdf)
  const oldId = ((await old.json()) as { stageId: string }).stageId
  const oldKey = `library/lib-a/staging/${oldId}.pdf`
  const entry = objects.get(oldKey)
  assert.ok(entry)
  entry.uploaded = new Date(Date.now() - 4 * 24 * 60 * 60 * 1000)
  const fresh = await send('writer', 'POST', stagePath, pdf)
  const freshId = ((await fresh.json()) as { stageId: string }).stageId
  assert.deepEqual(staged(), [`library/lib-a/staging/${freshId}.pdf`])

  // An import of what the song already has is no import: the same PDF again, or another PDF that says the same lead sheet
  const songPdfs = () => [...objects.keys()].filter(k => k.includes('/song-pdfs/'))
  const before = songPdfs().length
  const stageAndTake = async (bytes: ArrayBuffer) => {
    const staged = (await (await send('writer', 'POST', stagePath, bytes)).json()) as {
      stageId: string
    }
    const taken = await take('writer', staged.stageId)
    assert.equal(taken.status, 200)
    return (await taken.json()) as { unchanged: boolean; musicxml: string | null }
  }
  const again = await stageAndTake(pdf)
  assert.equal(again.unchanged, true)
  assert.equal(songPdfs().length, before, 'the same PDF is kept once')
  assert.deepEqual(
    staged(),
    [`library/lib-a/staging/${freshId}.pdf`],
    'and the staged one is taken away'
  )
  // (the same sheet printed again: other bytes, the same lead sheet)
  const reprinted = new Uint8Array([
    ...new Uint8Array(pdf),
    ...new TextEncoder().encode('\n%printed again\n'),
  ]).buffer as ArrayBuffer
  const same = await stageAndTake(reprinted)
  assert.equal(same.unchanged, true)
  assert.match(
    same.musicxml ?? '',
    /<score-partwise/,
    'it is still read, so the import has its lead sheet'
  )
  assert.equal(songPdfs().length, before)
  // (a PDF that says something else is kept, and is then the song's)
  const other = await stageAndTake(await leadSheetFrom('D4'))
  assert.equal(other.unchanged, false)
  assert.equal(songPdfs().length, before + 1)

  // A PDF with no lead sheet in it is staged all the same, and says so
  const plain = new TextEncoder().encode(
    '%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj\ntrailer<</Root 1 0 R/Size 4>>\n%%EOF'
  ).buffer as ArrayBuffer
  const empty = await send('writer', 'POST', stagePath, plain)
  assert.equal(empty.status, 200)
  assert.equal(((await empty.json()) as { musicxml: unknown }).musicxml, null)

  // An object with no date or no record of who staged it is not swept, and is no one's to take
  objects.set('library/lib-a/staging/00000000-odd.pdf', {
    value: pdf,
    uploaded: undefined as unknown as Date,
  })
  assert.equal((await take('writer', '00000000-odd')).status, 404)
  await send('writer', 'POST', stagePath, pdf)
  assert.ok(objects.has('library/lib-a/staging/00000000-odd.pdf'))

  // A PDF with no score is identified by its exact bytes. Vary the PDF comment
  // and which writer stages it, then check isolation, retrieval and replay.
  await fc.assert(
    fc.asyncProperty(fc.nat(), fc.boolean(), async (number, swap) => {
      objects.clear()
      const [owner, otherWriter] = swap ? ['other', 'writer'] : ['writer', 'other']
      const bytes = new Uint8Array([
        ...new Uint8Array(plain),
        ...new TextEncoder().encode(`\n% copy ${number}\n`),
      ]).buffer
      const staged = await send(owner, 'POST', stagePath, bytes)
      assert.equal(staged.status, 200)
      const { stageId } = (await staged.json()) as { stageId: string }
      assert.equal((await take(otherWriter, stageId)).status, 404)
      assert.equal((await send('reader', 'GET', songPath)).status, 404)
      assert.equal((await take(owner, stageId)).status, 200)
      assert.equal((await take(owner, stageId)).status, 404)
      assert.deepEqual(await (await send('reader', 'GET', songPath)).arrayBuffer(), bytes)
      const repeated = await send(otherWriter, 'PUT', songPath, bytes)
      assert.equal(((await repeated.json()) as { unchanged: boolean }).unchanged, true)
      assert.equal(songPdfs().length, 1)
    }),
    {
      seed: Number(process.env.CHORDLESS_FUZZ_SEED ?? 20261221),
      numRuns: Number(process.env.CHORDLESS_FUZZ_RUNS ?? 20),
    }
  )
})
