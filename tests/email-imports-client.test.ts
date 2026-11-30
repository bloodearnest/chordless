/**
 * The page's calls for setlists waiting from email (src/js/email-imports.ts): signed in, and a setlist checked as a
 * link's is.
 */
import { expect } from '@open-wc/testing'
import { emailImports } from '../src/js/email-imports.ts'
import { installFakeAuthWorker, sessionFor } from './fake-auth-worker.ts'

const { it } = window

it('lists, reads and removes the setlists waiting, with the signed-in session', async () => {
  const { worker, uninstall } = installFakeAuthWorker()
  worker.stored = {
    blob: '',
    metadata: { session: sessionFor('access') },
    updated_at: new Date().toISOString(),
  }
  const original = window.fetch
  const calls: { path: string; method: string; auth: string | null }[] = []
  window.fetch = async (input, init) => {
    const path = new URL(String(input)).pathname
    calls.push({
      path,
      method: init?.method ?? 'GET',
      auth: new Headers(init?.headers).get('Authorization'),
    })
    const body =
      path === '/api/email-imports'
        ? { imports: [{ id: '01ONE', receivedAt: '', name: 'Sunday', date: '', songs: 1 }] }
        : init?.method === 'DELETE'
          ? { ok: true }
          : {
              id: '01ONE',
              setlist: {
                name: 'Sunday\u0000',
                date: 'not a date',
                songs: [{ title: 'Alpha Song', key: 'G', ccli: 'x' }],
              },
            }
    return Response.json(body)
  }
  try {
    expect((await emailImports.list()).map(each => each.id)).to.deep.equal(['01ONE'])
    const setlist = await emailImports.get('01ONE')
    expect(setlist.name).to.equal('Sunday ')
    expect(setlist.date).to.equal('')
    expect(setlist.songs[0]).to.include({ title: 'Alpha Song', key: 'G', ccli: null })
    await emailImports.remove('01ONE')
    expect(calls.map(call => `${call.method} ${call.path}`)).to.deep.equal([
      'GET /api/email-imports',
      'GET /api/email-imports/01ONE',
      'DELETE /api/email-imports/01ONE',
    ])
    expect(calls.every(call => call.auth?.startsWith('Bearer '))).to.equal(true)
  } finally {
    window.fetch = original
    uninstall()
  }
})
