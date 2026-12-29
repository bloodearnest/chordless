/** What importing shares once a song is saved on this device (src/js/import/keep-import.ts): its way to the server, and a way to try again */
import { expect } from '@open-wc/testing'
import { keepImport } from '../src/js/import/keep-import.ts'
import { must } from './must.ts'
import { clearToasts, shownToast, suppressConsoleLogs, waitUntil } from './test-helpers.ts'

const { it, afterEach } = window

suppressConsoleLogs()
afterEach(() => clearToasts())

it('says when what was imported did not reach the server, and sends it again when asked', async () => {
  const waiting = new Map([['song', 'stage']])
  let tries = 0
  const keep = async (_space: unknown, pdfs: typeof waiting) => {
    tries++
    if (tries === 1) throw new Error('down')
    pdfs.clear()
  }
  await keepImport('no-such-space', waiting, keep as never)
  await waitUntil(() => shownToast())
  expect(must(shownToast()).message).to.contain('not on the server')
  expect(waiting.size).to.equal(1)
  must(must(shownToast()).action).run()
  await waitUntil(() => waiting.size === 0)
  expect(tries).to.equal(2)
})
