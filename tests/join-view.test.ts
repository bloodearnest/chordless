import { expect, fixture, html } from '@open-wc/testing'
import type { InviteJoin } from '../src/components/invite-join.ts'
import { churchJoinUrl, type JoinView } from '../src/js/views/join-view.ts'
import '../src/js/views/join-view.ts'

const { describe, it } = window

describe('join-view', () => {
  it("sends an older invite link to the church's page, with the invite in its fragment", () => {
    expect(churchJoinUrl({ name: 'join', teamId: 'team-1', code: 'abc' }, '')).to.equal(
      '/account/churches#team=team-1&code=abc'
    )
  })

  it('reads an older link, whose invite is its fragment', () => {
    const code = 'c'.repeat(20)
    expect(churchJoinUrl({ name: 'join' }, `#team-0001.${code}`)).to.equal(
      `/account/churches#team=team-0001&code=${code}`
    )
  })

  it('has no church page to send a short code, or no code, to: they are its own page', () => {
    expect(churchJoinUrl({ name: 'join', code: 'KXR7M2QD' }, '')).to.equal(null)
    expect(churchJoinUrl({ name: 'join' }, '')).to.equal(null)
    expect(churchJoinUrl({ name: 'join' }, '#not-an-invite')).to.equal(null)
    expect(churchJoinUrl(undefined, '')).to.equal(null)
  })

  it('goes to the church page as soon as it is shown, for an older link', async () => {
    const went: string[] = []
    const view = document.createElement('join-view') as JoinView
    view.go = url => void went.push(url)
    view.route = { name: 'join', teamId: 't', code: 'k' }
    await fixture<JoinView>(html`${view}`)
    expect(went).to.deep.equal(['/account/churches#team=t&code=k'])
    expect(view.querySelector('invite-join')).to.equal(null)
  })

  it('shows the invite for a short code, and does not leave', async () => {
    const went: string[] = []
    const view = document.createElement('join-view') as JoinView
    view.go = url => void went.push(url)
    view.route = { name: 'join', code: 'KXR7M2QD' }
    await fixture<JoinView>(html`${view}`)
    expect(went).to.deep.equal([])
    expect(view.querySelector<InviteJoin>('invite-join')?.code).to.equal('KXR7M2QD')
  })

  it('does not go again for a change that is not the route', async () => {
    const went: string[] = []
    const view = document.createElement('join-view') as JoinView
    view.go = url => void went.push(url)
    view.route = { name: 'join', teamId: 't', code: 'k' }
    await fixture<JoinView>(html`${view}`)
    view.restoredState = { scroll: 3 }
    await view.updateComplete
    expect(went).to.have.length(1)
  })

  it('is where a code is typed before it has a route', async () => {
    const view = document.createElement('join-view') as JoinView
    await fixture<JoinView>(html`${view}`)
    expect(view.querySelector<InviteJoin>('invite-join')?.code).to.equal('')
  })

  it('is where a code is typed when there is none', async () => {
    const view = document.createElement('join-view') as JoinView
    view.go = () => {}
    view.route = { name: 'join' }
    await fixture<JoinView>(html`${view}`)
    expect(view.querySelector<InviteJoin>('invite-join')?.code).to.equal('')
  })
})
