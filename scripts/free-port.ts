/**
 * Prints a TCP port that nothing is listening on: the operating system's own choice (a bind to port 0), for a run of the tests to
 * serve on. Two runs, in one worktree or two, then never meet on a port, and a run never finds another's server where its own
 * should be (`playwright.ports.ts`, docs/TESTING.md). Usage: `node scripts/free-port.ts`
 */
import { createServer } from 'node:net'

const server = createServer()
server.listen(0, '127.0.0.1', () => {
  const address = server.address()
  console.log(typeof address === 'object' && address ? address.port : '')
  server.close()
})
