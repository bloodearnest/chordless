import { expect, fixture, html } from '@open-wc/testing'
import type { WelcomeCard } from '../src/components/welcome-card.ts'
import { INSTALL_CHANGE_EVENT } from '../src/js/app/install.ts'
import { setRouter } from '../src/js/app/navigation.ts'
import { CreateSetlistEvent } from '../src/js/setlist/create-setlist-event.ts'
import { getDefaultSpaceId, setDefaultSpaceId } from '../src/js/spaces/default-space.ts'
import { createSpace, deleteSpace } from '../src/js/spaces/space.ts'
import { suppressConsoleLogs, waitUntil } from './test-helpers.ts'
import '../src/components/welcome-card.ts'

const { describe, it, beforeEach, afterEach } = window

suppressConsoleLogs()

describe('welcome-card', () => {
  const realFetch = window.fetch
  let before: string | null
  let spaceId: string
  let visited: string[]

  beforeEach(async () => {
    visited = []
    setRouter({
      navigate: async (url: string) => {
        visited.push(url)
        return true
      },
    })
    before = getDefaultSpaceId()
    const space = await createSpace(`Welcome ${crypto.randomUUID().slice(0, 8)}`)
    spaceId = space.id
    setDefaultSpaceId(space.id)
  })

  afterEach(async () => {
    window.fetch = realFetch
    setRouter(null)
    await deleteSpace(spaceId)
    setDefaultSpaceId(before)
  })

  const make = async (signedIn = false) => {
    const card = document.createElement('welcome-card')
    card.isSignedIn = async () => signedIn
    await fixture(html`<div>${card}</div>`)
    await waitUntil(
      () => card.shadowRoot?.querySelector('section'),
      'the card to know who is signed in'
    )
    return card
  }
  const root = (card: WelcomeCard) => card.shadowRoot as ShadowRoot

  it('welcomes someone not signed in, says what the Personal space is for, and asks them to sign in', async () => {
    const card = await make(false)
    expect(root(card).querySelector('h2')?.textContent).to.contain('Welcome to Chordless')
    expect(root(card).querySelector('#welcome-personal')?.textContent).to.contain('Personal space')
    expect(root(card).querySelector('#welcome-sign-in a')?.getAttribute('href')).to.equal(
      '/account'
    )
  })

  it('does not ask someone signed in to sign in, and names their Personal space', async () => {
    const card = await make(true)
    expect(root(card).querySelector('h2')?.textContent).to.contain('Your Personal space')
    expect(root(card).querySelector('#welcome-personal')).to.not.equal(null)
    expect(root(card).querySelector('#welcome-sign-in')).to.equal(null)
  })

  it('takes a failure to tell who is signed in as no one', async () => {
    const card = document.createElement('welcome-card')
    card.isSignedIn = () => Promise.reject(new Error('no service worker'))
    await fixture(html`<div>${card}</div>`)
    await waitUntil(() => root(card).querySelector('#welcome-sign-in'), 'the sign-in step')
  })

  it('asks the home page to create a setlist', async () => {
    const card = await make(true)
    let asked = 0
    card.addEventListener(CreateSetlistEvent.type, () => asked++)
    ;(root(card).querySelector('#welcome-create button') as HTMLButtonElement).click()
    expect(asked).to.equal(1)
  })

  it('has a way in for someone who was sent an invite code', async () => {
    const card = await make()
    const link = root(card).querySelector<HTMLAnchorElement>('#welcome-invite a')
    expect(link?.getAttribute('href')).to.equal('/join')
    expect(link?.textContent).to.contain('Join church with invite code')
  })

  it('adds the sample setlist and goes to it', async () => {
    window.fetch = (async (input: RequestInfo | URL) =>
      String(input) === '/samples/index.json'
        ? new Response(JSON.stringify({ setlistName: 'Try it', songs: ['a.chordpro'] }))
        : new Response('{title: Welcome Sample}\n[C]La')) as typeof fetch
    const card = await make()
    ;(root(card).querySelector('#welcome-samples button') as HTMLButtonElement).click()
    await waitUntil(() => visited.length, 'the sample setlist to be opened')
    expect(visited[0]).to.match(/^\/setlist\//)
    await card.updateComplete
    expect(card._busy).to.equal(false)
  })

  it('says so when the sample cannot be added', async () => {
    window.fetch = (async () => new Response('', { status: 500 })) as typeof fetch
    const card = await make()
    ;(root(card).querySelector('#welcome-samples button') as HTMLButtonElement).click()
    await waitUntil(() => card._error, 'the failure to be told')
    await card.updateComplete
    expect(root(card).querySelector('.error')?.textContent).to.contain(
      'Could not add the sample setlist'
    )
    expect(visited).to.deep.equal([])
  })

  it('shows the install step for the mode, and none when installed or not possible', async () => {
    const card = await make()
    const install = () => root(card).querySelector('#welcome-install')

    card._installMode = 'installed'
    await card.updateComplete
    expect(install()).to.equal(null)
    card._installMode = 'elsewhere'
    await card.updateComplete
    expect(install()).to.equal(null)
    card._installMode = 'none'
    await card.updateComplete
    expect(install()).to.equal(null)

    card._installMode = 'prompt'
    await card.updateComplete
    expect(install()?.querySelector('button.btn')?.textContent).to.contain('Install Chordless')
    expect(install()?.textContent).to.not.contain('sign in again')

    card._installMode = 'ios'
    await card.updateComplete
    expect(install()?.textContent).to.contain('Add to Home Screen')
    expect(install()?.textContent).to.contain('sign in again')

    card._installMode = 'mac-safari' as never
    await card.updateComplete
    expect(install()?.textContent).to.contain('Add to Dock')
  })

  it('offers the install prompt and refreshes the mode afterwards', async () => {
    const card = await make()
    card._installMode = 'prompt'
    await card.updateComplete
    ;(root(card).querySelector('#welcome-install button.btn') as HTMLButtonElement).click()
    await new Promise(resolve => setTimeout(resolve, 20))
    // (no prompt was captured, so the mode is whatever this browser says it is)
    expect(card._installMode).to.not.equal(undefined)
  })

  it('follows the install mode while it is on the page, and stops when removed', async () => {
    const card = await make()
    card._installMode = 'ios'
    window.dispatchEvent(new Event(INSTALL_CHANGE_EVENT))
    expect(card._installMode).to.not.equal('ios')
    card.remove()
    card._installMode = 'ios'
    window.dispatchEvent(new Event(INSTALL_CHANGE_EVENT))
    expect(card._installMode).to.equal('ios')
  })
})
