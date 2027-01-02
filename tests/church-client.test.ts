import { expect } from '@open-wc/testing'
import { churchClient } from '../src/js/spaces/church-client.ts'
import { installFakeAuthWorker, sessionFor } from './fake-auth-worker.ts'
import { must } from './must.ts'

const { it } = window

it('sends church administration calls with the signed-in session', async () => {
  const { worker, uninstall } = installFakeAuthWorker()
  worker.stored = {
    blob: '',
    metadata: { session: sessionFor('access') },
    updated_at: new Date().toISOString(),
  }
  const original = window.fetch
  const calls: { path: string; method: string; body: unknown }[] = []
  window.fetch = async (input, init) => {
    calls.push({
      path: new URL(String(input)).pathname,
      method: init?.method ?? 'GET',
      body: init?.body ? JSON.parse(String(init.body)) : null,
    })
    if (init?.method === 'DELETE') return new Response(null, { status: 204 })
    return new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } })
  }
  try {
    await churchClient.list()
    await churchClient.matches('123')
    await churchClient.create({
      name: 'Church',
      country: 'GB',
      city: 'York',
      postcode: null,
      ccliLicence: null,
      licences: {},
    })
    await churchClient.update('c', {
      name: 'Church',
      country: 'GB',
      city: 'York',
      postcode: null,
      ccliLicence: null,
      licences: {},
    })
    await churchClient.teams('c')
    await churchClient.members('c')
    await churchClient.addTeam('c', 'Morning')
    await churchClient.archiveTeam('c', 't')
    await churchClient.restoreTeam('c', 't')
    await churchClient.setTeamColour('c', 't', '#112233')
    await churchClient.renameTeam('c', 't', 'Evening')
    await churchClient.deleteTeam('c', 't')
    await churchClient.addToTeam('c', 't', 'a')
    await churchClient.removeFromTeam('c', 't', 'a')
    await churchClient.setRole('c', 'a', 'writer')
    await churchClient.removeMember('c', 'a')
    await churchClient.invite('c', ['t', 'u'], 'a@example.com', 'reader')
    await churchClient.invites('c')
    await churchClient.cancelInvite('c', 'i 1')
    await churchClient.join('t', 'secret')
    expect(
      calls.find(call => call.path.endsWith('/members/a') && call.method === 'PUT')?.body
    ).to.deep.equal({ role: 'writer' })
    const listed = must(
      calls.find(call => call.path.endsWith('/churches/c/invites') && call.method === 'GET')
    )
    expect(listed.method).to.equal('GET')
    const cancelled = must(
      calls.find(call => call.method === 'DELETE' && call.path.includes('/invites/'))
    )
    expect(cancelled.path).to.contain('/churches/c/invites/i%201')
    // (one invitation for the church, with its teams in it)
    const invite = must(calls.find(call => call.path.endsWith('/churches/c/invites')))
    expect(invite.method).to.equal('POST')
    expect(invite.body).to.deep.equal({ email: 'a@example.com', role: 'reader', teams: ['t', 'u'] })
    expect(calls.at(-1)?.body).to.deep.equal({ teamId: 't', code: 'secret' })
  } finally {
    window.fetch = original
    uninstall()
  }
})

it('looks an invite up with no sign-in, and joins with the code alone', async () => {
  const original = window.fetch
  const calls: { path: string; auth: string | null; body: unknown }[] = []
  let status = 200
  window.fetch = async (input, init) => {
    calls.push({
      path: new URL(String(input), location.origin).pathname,
      auth: new Headers(init?.headers).get('authorization'),
      body: init?.body ? JSON.parse(String(init.body)) : null,
    })
    return new Response(status === 200 ? '{"teamName":"Worship Team"}' : '{}', { status })
  }
  try {
    expect(await churchClient.lookupInvite('KXR7M2QD')).to.deep.equal({ teamName: 'Worship Team' })
    expect(calls[0]).to.deep.equal({
      path: '/api/v2/church-invites/lookup',
      auth: null,
      body: { code: 'KXR7M2QD' },
    })
    // (a code that is not good is no error: the page says so)
    status = 404
    expect(await churchClient.lookupInvite('KXR7M2QD')).to.equal(null)
    // (anything else is, with the reason for people where there is one)
    status = 429
    const limited = await churchClient.lookupInvite('KXR7M2QD').catch(error => error)
    expect(limited.message).to.contain('Too many tries')
    expect(limited.status).to.equal(429)
    status = 500
    const failed = await churchClient.lookupInvite('KXR7M2QD').catch(error => error)
    expect(failed.message).to.contain('500')
  } finally {
    window.fetch = original
  }
})

it('joins with a code and no team', async () => {
  const { worker, uninstall } = installFakeAuthWorker()
  worker.stored = {
    blob: '',
    metadata: { session: sessionFor('access') },
    updated_at: new Date().toISOString(),
  }
  const original = window.fetch
  const calls: { path: string; body: unknown }[] = []
  window.fetch = async (input, init) => {
    calls.push({
      path: new URL(String(input)).pathname,
      body: init?.body ? JSON.parse(String(init.body)) : null,
    })
    return new Response('{"churchId":"c","teamId":"t"}', { status: 200 })
  }
  try {
    expect(await churchClient.joinWithCode('KXR7M2QD')).to.deep.equal({
      churchId: 'c',
      teamId: 't',
    })
    expect(calls).to.deep.equal([
      { path: '/api/v2/church-invites/join', body: { code: 'KXR7M2QD' } },
    ])
  } finally {
    window.fetch = original
    uninstall()
  }
})
