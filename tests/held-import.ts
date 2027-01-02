// A setlist read from an email, waiting on the Worker for the signed-in account (docs/EMAIL_IMPORT.md): the made-up
// email is read here as the Worker reads it, and the page's requests for it are answered with what was read.
import type { Page } from '@playwright/test'
import { checkImport } from '../src/js/import/check-import.ts'
import { readEmail } from '../src/js/import/email-mime.ts'
import { importFromEmail } from '../src/js/import/email-setlist.ts'
import { readPdfText } from '../src/js/import/pdf-text.ts'
import { chartsToHold } from '../worker/src/email-imports.ts'
import { chartToKeep } from '../worker/src/read-pdf.ts'

const ID = '01HELD0000000000000000000A'

/**
 * Sign in, as far as the page can tell, from its next load on. The app is open already, and the Worker's `/session/cookie` is answered as
 * one that cannot be asked, so that the sign-in stays (`confirmSession`)
 */
export async function keepSignIn(page: Page): Promise<void> {
  await page.evaluate(
    metadata =>
      new Promise<void>((resolve, reject) => {
        const { port1, port2 } = new MessageChannel()
        port1.onmessage = ({ data }) =>
          data.success ? resolve() : reject(new Error('The sign-in was not kept'))
        navigator.serviceWorker.controller?.postMessage(
          { type: 'STORE_BLOB', data: { blob: '', metadata }, messageId: 'held-import' },
          [port2]
        )
      }),
    { scope: '', user: { name: 'Me Myself', email: 'me@example.com' } }
  )
}

/** Sign in, and open the setlist waiting from this email. The app is open already */
export async function openHeldImport(page: Page, raw: Buffer): Promise<void> {
  const read = await readEmail(raw, readPdfText, chartToKeep)
  const found = importFromEmail(read)
  const setlist = checkImport(found)
  const charts = chartsToHold(found, read.charts)
  // (answered in the page: WebKit does not show page.route the requests of a page that a service worker controls)
  const answers = ({
    id,
    setlist,
    charts,
  }: {
    id: string
    setlist: unknown
    charts: { filename: string; chordpro: string }[]
  }) => {
    const real = window.fetch
    window.fetch = async (input, init) => {
      const { pathname } = new URL(input instanceof Request ? input.url : input, location.href)
      // (the Worker cannot be asked whether the session has ended, so the sign-in stays: `confirmSession`)
      if (pathname === '/session/cookie') return Response.json({}, { status: 503 })
      if (pathname === '/api/v2/email-imports') return Response.json({ imports: [] })
      if (pathname === `/api/v2/email-imports/${id}/charts`) return Response.json({ charts })
      // (a chart put to be imported waits, as itself, until it is saved. The page is loaded again on the way, so the test's own storage has it)
      if (pathname === '/api/v2/song-imports/files') {
        const url = new URL(input instanceof Request ? input.url : input, location.href)
        const name = url.searchParams.get('name')
        const text = await new Response(init?.body).text()
        const song = {
          id: '01SONG0000000000000000000A',
          version: 1,
          createdAt: '',
          expiresAt: '',
          title: name?.replace(/\.pdf$/, ''),
          ccli: null,
          songSelect: false,
          pickedKey: null,
          lacks: [],
          chart: { key: null, name },
          sheet: null,
        }
        sessionStorage.setItem('test:waiting', JSON.stringify({ import: song, chordpro: text }))
        return Response.json({ import: song, joined: false })
      }
      if (pathname.startsWith('/api/v2/song-imports/'))
        return Response.json(
          init?.method === 'DELETE'
            ? { ok: true }
            : {
                ...JSON.parse(sessionStorage.getItem('test:waiting') as string),
                musicxml: null,
              }
        )
      if (pathname === `/api/v2/email-imports/${id}`)
        return Response.json(init?.method === 'DELETE' ? {} : { setlist })
      return real(input, init)
    }
  }
  const held = { id: ID, setlist, charts }
  // (on the page that is open too: signed in, it asks the Worker things, which knows no such session and would end it)
  await page.evaluate(answers, held)
  await page.addInitScript(answers, held)
  await keepSignIn(page)
  await page.goto(`/import-setlist/${ID}`)
}
