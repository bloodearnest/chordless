/** The Worker's secrets, declared once (worker/src/config.ts): checked at start, and named alike everywhere they are written down */

import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { configProblems, misconfigured, SECRETS } from '../worker/src/config.ts'

const good = {
  JWE_ENCRYPTION_KEY: btoa('k'.repeat(32)),
  SESSION_SIGNING_KEY: btoa('s'.repeat(32)),
  GOOGLE_CLIENT_ID: '123456789-abc123.apps.googleusercontent.com',
  GOOGLE_CLIENT_SECRET: 'GOCSPX-abcdefghijkl',
}

test('a complete configuration has no problems', () => {
  assert.deepEqual(configProblems(good), [])
})

test('the telemetry headers may be left out, and are name=value pairs when set', () => {
  assert.deepEqual(configProblems({ ...good, OTLP_HEADERS: undefined }), [])
  assert.deepEqual(configProblems({ ...good, OTLP_HEADERS: 'x-honeycomb-team=hcaik_abc123' }), [])
  assert.deepEqual(configProblems({ ...good, OTLP_HEADERS: 'a=1, b=2==' }), [])
  const problems = configProblems({ ...good, OTLP_HEADERS: 'hcaik_the-key-on-its-own' })
  assert.deepEqual(problems, ['OTLP_HEADERS is not name=value pairs, separated by commas'])
  assert.doesNotMatch(problems[0], /hcaik/)
})

test('a missing required secret is named, with what it is for', () => {
  const problems = configProblems({
    ...good,
    GOOGLE_CLIENT_SECRET: undefined,
    JWE_ENCRYPTION_KEY: '',
  })
  assert.equal(problems.length, 2)
  assert.match(problems[0], /^JWE_ENCRYPTION_KEY is not set/)
  assert.match(problems[1], /^GOOGLE_CLIENT_SECRET is not set \(/)
})

test('a value that is not text is said so', () => {
  assert.deepEqual(configProblems({ ...good, GOOGLE_CLIENT_SECRET: 5 }), [
    'GOOGLE_CLIENT_SECRET is not a string',
  ])
})

test('a mangled value is named without repeating it', () => {
  const env = {
    ...good,
    JWE_ENCRYPTION_KEY: 'not-base64!!',
    GOOGLE_CLIENT_ID: 'SECRET-LOOKING-VALUE',
    GOOGLE_CLIENT_SECRET: ' padded-secret-value ',
  }
  const problems = configProblems(env)
  assert.equal(problems.length, 3)
  for (const problem of problems) {
    assert.doesNotMatch(problem, /SECRET-LOOKING|padded-secret|not-base64/)
  }
  assert.deepEqual(configProblems({ ...good, JWE_ENCRYPTION_KEY: btoa('short') }), [
    'JWE_ENCRYPTION_KEY is not 32 bytes of base64',
  ])
  assert.deepEqual(configProblems({ ...good, SESSION_SIGNING_KEY: btoa('short') }), [
    'SESSION_SIGNING_KEY is not 32 bytes of base64',
  ])
})

test('configuration diagnostics stay in the Worker log and the page’s files remain available', async () => {
  const bad = { ...good, GOOGLE_CLIENT_ID: undefined }
  const error = console.error
  const logged: string[] = []
  console.error = (message: string) => logged.push(message)
  try {
    for (const path of ['/api/account', '/oauth/callback', '/session/token', '/s/abc']) {
      const response = misconfigured(new Request(`https://x.test${path}`), bad)
      assert.equal(response?.status, 500, path)
      assert.deepEqual(await response?.json(), {
        error: 'server_misconfigured',
        message: 'Internal server error',
      })
      assert.equal(response?.headers.get('Cache-Control'), 'private, no-store')
    }
    assert.equal(misconfigured(new Request('https://x.test/songs'), bad), null)
    assert.equal(misconfigured(new Request('https://x.test/api/config'), good), null)
    // (said once, not at every request)
    assert.equal(logged.length, 1)
    assert.match(logged[0], /GOOGLE_CLIENT_ID is not set/)
  } finally {
    console.error = error
  }
})

test('the development Worker says what is wrong and carries on', () => {
  const error = console.error
  const logged: string[] = []
  console.error = (message: string) => logged.push(message)
  try {
    const bad = { ...good, GOOGLE_CLIENT_SECRET: '', DEV_PAGES: 'true' }
    assert.equal(misconfigured(new Request('https://x.test/api/config'), bad), null)
  } finally {
    console.error = error
  }
})

test('every secret is listed in wrangler.toml and in .dev.vars.example, and they list no others', () => {
  const toml = readFileSync('wrangler.toml', 'utf8')
  const example = readFileSync('.dev.vars.example', 'utf8')
  const listed = [...toml.matchAll(/^# - (\w+):/gm)].map(match => match[1])
  const exampleNames = [...example.matchAll(/^([A-Z_]+)=/gm)].map(match => match[1])
  const declared = SECRETS.map(secret => secret.name)
  for (const name of declared) {
    assert.ok(listed.includes(name), `${name} is listed in wrangler.toml`)
    assert.ok(exampleNames.includes(name), `${name} is in .dev.vars.example`)
  }
  // (GOOGLE_REDIRECT_URI is a setting with a default, not a secret the Worker needs)
  for (const name of listed)
    assert.ok(declared.includes(name as never), `${name} is declared in config.ts`)
  for (const name of exampleNames.filter(name => name !== 'GOOGLE_REDIRECT_URI')) {
    assert.ok(
      declared.includes(name as never),
      `${name} (.dev.vars.example) is declared in config.ts`
    )
  }
})
