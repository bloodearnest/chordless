/**
 * Whether an email to the import address is from who it says (worker/src/email-sender.ts): Cloudflare's own
 * Authentication-Results, first in the message, with a DMARC pass, and one From: address.
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { addressOf, dmarcPassed, headerFields, trustedSender } from '../worker/src/email-sender.ts'

const message = (...fields: string[]) =>
  new TextEncoder().encode([...fields, '', 'Body: not a header', ''].join('\r\n'))

test('a sender is trusted only on Cloudflare’s first result passing DMARC', () => {
  const from = 'From: Ann Smith <Ann@Example.com>'
  const ok =
    'Authentication-Results: mx.cloudflare.net;\r\n  spf=pass smtp.mailfrom=example.com;\r\n  dkim=pass header.d=example.com; dmarc=pass (p=reject) header.from=example.com'
  assert.equal(trustedSender(message(ok, from)), 'ann@example.com')
  assert.equal(
    trustedSender(
      message('Authentication-Results: mx.cloudflare.net; spf=pass; dkim=pass; dmarc=fail', from)
    ),
    null
  )
  assert.equal(
    trustedSender(message('Authentication-Results: mx.cloudflare.net; spf=pass; dkim=pass', from)),
    null,
    'no DMARC result'
  )
  assert.equal(
    trustedSender(message('Authentication-Results: evil.test; dmarc=pass', ok, from)),
    null,
    'only the first field counts'
  )
  assert.equal(trustedSender(message(from)), null, 'no results at all')
  assert.equal(
    trustedSender(message(ok, from, 'From: other@example.com')),
    null,
    'two From: fields'
  )
  assert.equal(trustedSender(message(ok)), null, 'no From:')
  assert.equal(
    trustedSender(
      message('Authentication-Results: mx.cloudflare.net; spf=pass (dmarc=pass)', from)
    ),
    null,
    'a comment is not a result'
  )
})

test('only Cloudflare’s own id counts, with a version or not, and only a result of pass', () => {
  const passed = (value: string) => dmarcPassed([{ name: 'authentication-results', value }])
  assert.equal(passed('mx.cloudflare.net 1; dmarc=pass'), true)
  assert.equal(passed('mx.cloudflare.net;dmarc=pass header.from=example.com'), true)
  assert.equal(passed('mxxcloudflarexnet; dmarc=pass'), false)
  assert.equal(passed('mx.cloudflare.net.evil.test; dmarc=pass'), false)
  assert.equal(passed('mx.cloudflare.net; dmarc=passed'), false)
  assert.equal(passed('mx.cloudflare.net; spf=pass dmarc=pass'), false)
})

test('the header ends at the first empty line, and folded fields are one', () => {
  const fields = headerFields(message('Subject: one\r\n two', 'X: y'))
  assert.deepEqual(fields, [
    { name: 'subject', value: 'one two' },
    { name: 'x', value: 'y' },
  ])
  assert.ok(
    !dmarcPassed(headerFields(new TextEncoder().encode('no colon here\nAuthentication-Results')))
  )
})

test('the address of a From: field', () => {
  assert.equal(addressOf('"Smith, Ann" <ann@example.com>'), 'ann@example.com')
  assert.equal(addressOf('ANN@example.com (Ann)'), 'ann@example.com')
  assert.equal(addressOf('Ann'), null)
})
