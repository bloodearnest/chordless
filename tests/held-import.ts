// A setlist read from an email, waiting on the Worker for the signed-in account (docs/EMAIL_IMPORT.md): the made-up
// email is read here as the Worker reads it, and the page's own requests for it are answered with what was read.
import type { Page } from '@playwright/test'
import { checkImport } from '../src/js/check-import.ts'
import { readEmail } from '../src/js/email-mime.ts'
import { importFromEmail } from '../src/js/email-setlist.ts'
import { readPdfText } from '../src/js/pdf-text.ts'

const ID = '01HELD0000000000000000000A'

/** Sign in, as far as the page can tell, and open the setlist waiting from this email. The app is open already */
export async function openHeldImport(page: Page, raw: Buffer): Promise<void> {
  const setlist = checkImport(importFromEmail(await readEmail(raw, readPdfText)))
  // (the Worker cannot be asked whether the session has ended, so the sign-in stays: `confirmSession`)
  await page.route('**/session/cookie', route => route.fulfill({ status: 503, json: {} }))
  await page.route('**/api/email-imports', route => route.fulfill({ json: { imports: [] } }))
  await page.route(`**/api/email-imports/${ID}`, route =>
    route.fulfill({ json: route.request().method() === 'GET' ? { setlist } : {} })
  )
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
  await page.goto(`/import-setlist/${ID}`)
}
