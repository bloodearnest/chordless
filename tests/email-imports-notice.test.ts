/**
 * The setlists page's link to setlists waiting from email (src/components/email-imports-notice.ts).
 */
import { expect, fixture, html, waitUntil } from '@open-wc/testing'
import type { EmailImportsNotice } from '../src/components/email-imports-notice.ts'
import type { WaitingImport } from '../src/js/email-imports.ts'
import { nothingFor, suppressConsoleLogs } from './test-helpers.ts'
import '../src/components/email-imports-notice.ts'

const { describe, it } = window

suppressConsoleLogs()

const waiting = (id: string): WaitingImport => ({
  id,
  receivedAt: '2099-10-20T10:00:00.000Z',
  name: 'Sunday',
  date: '2099-10-25',
  songs: 3,
})

describe('email-imports-notice', () => {
  const open = (list: () => Promise<WaitingImport[]>, user: { email: string } | null) =>
    fixture<EmailImportsNotice>(
      html`<email-imports-notice .list=${list} .signedInUser=${async () => user}></email-imports-notice>`
    )
  const link = (notice: EmailImportsNotice) => notice.shadowRoot?.querySelector('a') ?? null

  it('links to the import page when some are waiting, and says how many', async () => {
    let held = [waiting('01ONE')]
    const notice = await open(async () => held, { email: 'me@example.com' })
    await waitUntil(() => link(notice), 'the link')
    expect(link(notice)?.getAttribute('href')).to.equal('/import-setlist')
    expect(link(notice)?.textContent).to.equal('A setlist from an email is waiting to be made')
    held = [waiting('01ONE'), waiting('01TWO')]
    document.dispatchEvent(new Event('visibilitychange'))
    await waitUntil(() => /2 setlists/.test(link(notice)?.textContent ?? ''), 'two')
    held = []
    window.dispatchEvent(new Event('online'))
    await waitUntil(() => !link(notice), 'none')
  })

  it('shows nothing when nobody is signed in, or the Worker cannot be asked', async () => {
    let asked = false
    const signedOut = await open(async () => {
      asked = true
      return [waiting('01ONE')]
    }, null)
    await nothingFor(20)
    expect(link(signedOut)).to.equal(null)
    expect(asked).to.equal(false)
    const failing = await open(
      async () => {
        throw new Error('offline')
      },
      { email: 'me@example.com' }
    )
    await nothingFor(20)
    expect(link(failing)).to.equal(null)
    failing.remove()
    document.dispatchEvent(new Event('visibilitychange'))
  })
})
