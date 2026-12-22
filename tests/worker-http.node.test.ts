import assert from 'node:assert/strict'
import { test } from 'node:test'
import { etagMatches, message, readJson } from '../worker/src/http.ts'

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
