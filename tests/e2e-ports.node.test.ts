/**
 * The ports a Playwright run serves on are chosen for the run (`playwright.ports.ts`, `scripts/free-port.ts`): so that two runs
 * on one machine never meet on a port, and one never takes the other's server for its own. Run in a node of their own, as
 * the module puts what it chooses in the environment.
 */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { once } from 'node:events'
import { createServer } from 'node:net'
import { test } from 'node:test'

const node = (args: string[], env: Record<string, string> = {}) =>
  execFileSync(process.execPath, args, {
    encoding: 'utf8',
    env: { ...process.env, CHORDLESS_E2E_PORT: '', CHORDLESS_E2E_BUILT_PORT: '', ...env },
  }).trim()

const ports = (env: Record<string, string> = {}) =>
  JSON.parse(
    node(
      [
        '--input-type=module',
        '-e',
        "const m = await import('./playwright.ports.ts'); console.log(JSON.stringify([m.DEV_PORT, m.BUILT_PORT, process.env.CHORDLESS_E2E_PORT, process.env.CHORDLESS_E2E_BUILT_PORT]))",
      ],
      env
    )
  ) as [number, number, string, string]

async function listen(port: number) {
  const server = createServer()
  server.listen(port, '127.0.0.1')
  await once(server, 'listening')
  return server
}

test('the script prints a port that can be bound', async () => {
  const port = Number(node(['scripts/free-port.ts']))
  assert.ok(Number.isInteger(port) && port > 1023 && port < 65536, `a port: ${port}`)
  const server = await listen(port)
  server.close()
})

test('a run chooses a port for the development server and another for the build, and says which in the environment', () => {
  const [dev, built, devEnv, builtEnv] = ports()
  assert.notEqual(dev, built)
  assert.equal(devEnv, String(dev), 'so that the workers and the servers find the same ones')
  assert.equal(builtEnv, String(built))
})

test('another run avoids both ports while the first run is serving', async t => {
  // The operating system may legitimately reuse either port once released.
  const [dev, built] = ports()
  for (const port of [dev, built]) {
    const server = await listen(port)
    t.after(() => {
      server.close()
    })
  }
  const [nextDev, nextBuilt] = ports()
  for (const port of [nextDev, nextBuilt]) assert.ok(port !== dev && port !== built)
})

test('ports the environment names are the ports used, and are not chosen again', () => {
  const [dev, built] = ports({ CHORDLESS_E2E_PORT: '4321', CHORDLESS_E2E_BUILT_PORT: '4322' })
  assert.deepEqual([dev, built], [4321, 4322])
})
