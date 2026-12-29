/** A fetch that gives up (src/js/utils/fetch-in-time.ts), from a server here that answers, never answers, or stops part of the way */
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { after, before, describe, test } from 'node:test'
import {
  CALL_LIMITS,
  FILE_LIMITS,
  fetchInTime,
  isTimeout,
  within,
} from '../src/js/utils/fetch-in-time.ts'

const LONG = 60_000

describe('fetchInTime', () => {
  let origin = ''
  const server = createServer((request, response: ServerResponse) => {
    if (request.url === '/answers') response.end('all of it')
    if (request.url === '/stops') {
      response.writeHead(200, { 'Content-Length': '100' })
      response.write('some of it')
    }
    // (and any other is never answered)
  })
  before(async () => {
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  })
  after(() => {
    server.closeAllConnections()
    server.close()
  })

  test('gives the answer, and lets it be read after the time to begin is over', async () => {
    const response = await fetchInTime(`${origin}/answers`, {}, { answer: 1000, whole: LONG })
    await new Promise(resolve => setTimeout(resolve, 1100))
    assert.equal(await response.text(), 'all of it')
  })

  test('gives up where nothing answers', async () => {
    await assert.rejects(fetchInTime(`${origin}/never`, {}, { answer: 50, whole: LONG }), isTimeout)
    await assert.rejects(fetchInTime(`${origin}/never`, {}, { answer: LONG, whole: 50 }), isTimeout)
  })

  test('gives up on an answer that stops part of the way', async () => {
    const response = await fetchInTime(`${origin}/stops`, {}, { answer: LONG, whole: 500 })
    assert.equal(response.status, 200)
    await assert.rejects(response.text(), isTimeout)
  })

  test('stops for the caller’s own reason too, which is not a timeout', async () => {
    const caller = new AbortController()
    const call = fetchInTime(`${origin}/never`, { signal: caller.signal }, within(LONG))
    caller.abort()
    await assert.rejects(call, error => !isTimeout(error))
  })

  test('fails as a fetch does where there is no server, and that is not a timeout', async () => {
    await assert.rejects(fetchInTime('http://127.0.0.1:1/'), error => !isTimeout(error))
  })

  test('gives a file longer than a call', () => {
    assert.ok(FILE_LIMITS.answer > CALL_LIMITS.answer)
    assert.ok(FILE_LIMITS.whole > CALL_LIMITS.whole)
  })
})
