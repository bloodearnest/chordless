/**
 * The page's calls for setlists waiting from email (src/js/import/email-imports.ts): signed in, and a setlist checked as a
 * link's is.
 */
import { expect } from '@open-wc/testing'
import { emailImports } from '../src/js/import/email-imports.ts'
import { markedFromPdf } from '../src/js/import/pdf-chart.ts'
import { installFakeAuthWorker, sessionFor } from './fake-auth-worker.ts'

const { it } = window

const CHART = markedFromPdf('[G]one', [])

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
      path === '/api/v2/email-imports'
        ? { imports: [{ id: '01ONE', receivedAt: '', name: 'Sunday', date: '', songs: 1 }] }
        : init?.method === 'DELETE'
          ? { ok: true }
          : path.endsWith('/charts')
            ? { charts: [{ filename: 'a.pdf', chordpro: CHART }, { filename: 'b.pdf' }] }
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
    expect([...(await emailImports.charts('01ONE'))]).to.deep.equal([['a.pdf', CHART]])
    await emailImports.remove('01ONE')
    expect(calls.map(call => `${call.method} ${call.path}`)).to.deep.equal([
      'GET /api/v2/email-imports',
      'GET /api/v2/email-imports/01ONE',
      'GET /api/v2/email-imports/01ONE/charts',
      'DELETE /api/v2/email-imports/01ONE',
    ])
    expect(calls.every(call => call.auth === null)).to.equal(true)
  } finally {
    window.fetch = original
    uninstall()
  }
})

it('asks which worship leader leads one, for a team, and takes only an id', async () => {
  const { worker, uninstall } = installFakeAuthWorker()
  worker.stored = {
    blob: '',
    metadata: { session: sessionFor('access') },
    updated_at: new Date().toISOString(),
  }
  const original = window.fetch
  const asked: string[] = []
  const answers: unknown[] = [{ leaderId: 'acct-pat' }, { leaderId: null }, { leaderId: 7 }]
  window.fetch = async input => {
    const url = new URL(String(input))
    asked.push(url.pathname + url.search)
    return Response.json(answers.shift())
  }
  try {
    expect(await emailImports.leader('01ONE', 'team one')).to.equal('acct-pat')
    expect(await emailImports.leader('01ONE', 'team-one')).to.equal(null)
    expect(await emailImports.leader('01ONE', 'team-one')).to.equal(null)
    expect(asked[0]).to.equal('/api/v2/email-imports/01ONE/leader?team=team+one')
  } finally {
    window.fetch = original
    uninstall()
  }
})
