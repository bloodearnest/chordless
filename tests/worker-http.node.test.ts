import assert from 'node:assert/strict'
import { test } from 'node:test'
import { etagMatches, message, readCapped, readCappedBuffer, readJson } from '../worker/src/http.ts'

test('message: the text of an error, or of whatever else was thrown', () => {
  assert.equal(message(new Error('Drive said no')), 'Drive said no')
  assert.equal(message('plain string'), 'plain string')
})

test("message: an OAuth error from Google says which, with Google's description when it has one", () => {
  const refused = (fields: object) => Object.assign(new Error('server said no'), fields)
  assert.equal(
    message(refused({ error: 'invalid_client', error_description: 'Unauthorized' })),
    'server said no: invalid_client (Unauthorized)'
  )
  assert.equal(
    message(refused({ error: 'redirect_uri_mismatch' })),
    'server said no: redirect_uri_mismatch'
  )
})

test('etagMatches: If-None-Match is compared weakly, as Cloudflare makes the ETag of a compressed answer weak', () => {
  const asking = (header?: string) =>
    new Request('https://chordless.app/', header ? { headers: { 'If-None-Match': header } } : {})
  const etag = '"abc"'
  assert.equal(etagMatches(asking('"abc"'), etag), true)
  // (what the browser keeps of an answer Cloudflare compressed, and sends back)
  assert.equal(etagMatches(asking('W/"abc"'), etag), true)
  assert.equal(etagMatches(asking('"abc"'), 'W/"abc"'), true)
  assert.equal(etagMatches(asking('"other", W/"abc"'), etag), true)
  assert.equal(etagMatches(asking('*'), etag), true)
  assert.equal(etagMatches(asking('"abcd"'), etag), false)
  assert.equal(etagMatches(asking('W/"other"'), etag), false)
  assert.equal(etagMatches(asking(), etag), false)
})

test('readJson: a body that is not JSON, or not an object, is refused', async () => {
  const post = (body: string) => new Request('https://chordless.test/', { method: 'POST', body })
  await assert.rejects(readJson(post('nope')), /not JSON/)
  await assert.rejects(readJson(post('[1]')), /not an object/)
  assert.deepEqual(await readJson(post('{"a":1}')), { a: 1 })
})

test('readCappedBuffer gives exactly what came, whatever length was declared', async () => {
  const sent = new Uint8Array([1, 2, 3, 4, 5, 6, 7])
  for (const declared of [undefined, '1', '7', '9']) {
    const body = new ReadableStream({
      start(controller) {
        for (const byte of sent) controller.enqueue(new Uint8Array([byte]))
        controller.close()
      },
    })
    const headers: Record<string, string> = declared ? { 'Content-Length': declared } : {}
    const init = { method: 'POST', headers, body, duplex: 'half' } as RequestInit
    const read = await readCappedBuffer(new Request('https://chordless.test/', init), 10)
    assert.ok(read)
    assert.deepEqual(new Uint8Array(read), sent, `declared ${declared}`)
  }
})

test('readCapped counts bytes across chunks and leaves an oversized declared body unread', async () => {
  const url = 'https://chordless.test/'
  const body = new ReadableStream({
    start(controller) {
      for (const chunk of [[0, 1], [], [255]]) controller.enqueue(new Uint8Array(chunk))
      controller.close()
    },
  })
  const request = new Request(url, { method: 'POST', body, duplex: 'half' } as RequestInit)
  const file = await readCapped(request, 3, 'audio/mpeg')
  assert.ok(file)
  assert.equal(file.type, 'audio/mpeg')
  assert.deepEqual(new Uint8Array(await file.arrayBuffer()), new Uint8Array([0, 1, 255]))

  const large = new Request(url, {
    method: 'POST',
    body: 'test',
    headers: { 'Content-Length': '4' },
  })
  assert.equal(await readCapped(large, 3), null)
  assert.equal(large.bodyUsed, false)
  assert.equal((await readCapped(new Request(url, { method: 'POST' }), 3))?.size, 0)
})
