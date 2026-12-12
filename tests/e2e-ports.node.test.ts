/**
 * The ports a Playwright run serves on are chosen for the run (`playwright.ports.ts`, `scripts/free-port.ts`): so that two runs
 * on one machine never meet on a port, and one never takes the other's server for its own. Run in a node of their own, as
 * the module puts what it chooses in the environment.
 */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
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

test('the script prints a port that nothing is on, and not the same at every run', async () => {
  const found = new Set<number>()
  for (let run = 0; run < 6; run++) {
    const port = Number(node(['scripts/free-port.ts']))
    assert.ok(Number.isInteger(port) && port > 1023 && port < 65536, `a port: ${port}`)
    found.add(port)
    // (it can be listened on: nothing has it)
    await new Promise<void>((resolve, reject) => {
      const server = createServer()
      server.once('error', reject)
      server.listen(port, '127.0.0.1', () => server.close(() => resolve()))
    })
  }
  assert.ok(found.size > 1, 'the system gives another port at another run')
})

test('a run chooses a port for the development server and another for the build, and says which in the environment', () => {
  const [dev, built, devEnv, builtEnv] = ports()
  assert.notEqual(dev, built)
  assert.equal(devEnv, String(dev), 'so that the workers and the servers find the same ones')
  assert.equal(builtEnv, String(built))
})

test('two runs do not choose the same ports', () => {
  const [first] = ports()
  const [second] = ports()
  assert.notEqual(first, second)
})

test('ports the environment names are the ports used, and are not chosen again', () => {
  const [dev, built] = ports({ CHORDLESS_E2E_PORT: '4321', CHORDLESS_E2E_BUILT_PORT: '4322' })
  assert.deepEqual([dev, built], [4321, 4322])
})
