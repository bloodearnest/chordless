/**
 * Account and Teams (account-page.ts): the account, then the spaces on this device with the one in
 * use first, switching, and the link that makes a Team. The sign-in is the fake service worker's.
 */
import { expect, fixture, html, waitUntil } from '@open-wc/testing'
import { AccountStateEvent } from '../src/components/account-card.ts'
import type { AccountPage } from '../src/components/account-page.ts'
import type { ChurchCard } from '../src/components/church-card.ts'
import '../src/components/account-page.ts'
import type { AppModal } from '../src/components/app-modal.ts'
import {
  type SpaceCard,
  SpaceDataEvent,
  SpaceDefaultEvent,
  SpaceManageEvent,
  SpaceSyncedEvent,
} from '../src/components/space-card.ts'
import { SpaceGoneEvent } from '../src/components/space-manager.ts'
import { getDefaultSpaceId, setDefaultSpaceId } from '../src/js/default-space.ts'
import {
  createSpace,
  deleteSpace,
  getCurrentSpace,
  renameSpace,
  setCurrentSpace,
} from '../src/js/space.ts'
import { TeamSpacesAddedEvent } from '../src/js/team-memberships.ts'
import { installFakeAuthWorker } from './fake-auth-worker.ts'
import { must } from './must.ts'
import { nextTimestamp, nothingFor, suppressConsoleLogs } from './test-helpers.ts'

const { describe, it, beforeEach, afterEach } = window

suppressConsoleLogs()

describe('account-page', () => {
  let uninstallWorker: () => void
  let before: { id: string | null; name: string }
  const made: string[] = []

  beforeEach(() => {
    ;({ uninstall: uninstallWorker } = installFakeAuthWorker())
    before = getCurrentSpace()
  })

  afterEach(async () => {
    uninstallWorker()
    for (const id of made.splice(0)) await deleteSpace(id).catch(() => {})
    if (before.id) await setCurrentSpace(before.id, before.name)
  })

  async function space(name: string) {
    const created = await createSpace(`${name} ${crypto.randomUUID().slice(0, 8)}`)
    made.push(created.id)
    return created
  }

  async function page() {
    const el = await fixture<AccountPage>(html`<account-page></account-page>`)
    // (it loads the list as it is added: loading it again waits for one that is done)
    await el.load()
    await el.updateComplete
    return el
  }
  const cards = (el: AccountPage) =>
    Array.from(el.shadowRoot?.querySelectorAll<SpaceCard>('space-card') ?? [])

  it('shows the account, a card for each space, and the device', async () => {
    const first = await space('First')
    const second = await space('Second')
    await setCurrentSpace(first.id, first.name)
    const el = await page()
    expect(el.shadowRoot?.querySelector('account-card')).to.not.equal(null)
    expect(el.shadowRoot?.querySelector('h2')?.textContent).to.equal('Personal Space')
    expect(cards(el).map(card => card.space.id)).to.include.members([first.id, second.id])
    // (a team is made by a church's admin, on the church's page: there is no Drive team to make here)
    expect(el.shadowRoot?.querySelector('a#create-team')).to.equal(null)
    expect(el.shadowRoot?.querySelector('storage-summary')).to.not.equal(null)
    expect(el.shadowRoot?.textContent).to.contain('invite link')
  })

  it('shows the personal space with what it is for, then a card for each church, and where to make or join one', async () => {
    const own = await space('Own')
    const el = await page()
    const team = (id: string, name: string, extra: object) => ({
      ...own,
      id,
      name,
      team: { id: `t-${id}`, role: 'writer' as const, ...extra },
    })
    el._spaces = [
      own,
      team('a1', 'Sunday', { churchId: 'c1', churchName: 'Gateway', followed: true }),
      // (a team of the church that the person is not on is not shown)
      team('a2', 'Youth', { churchId: 'c1', churchName: 'Gateway', followed: false }),
      team('b1', 'Events', { churchId: 'c2' }),
      team('legacy', 'Old team', {}),
    ]
    await el.updateComplete
    const root = must(el.shadowRoot)
    expect(Array.from(root.querySelectorAll('section')).map(section => section.id)).to.deep.equal([
      'personal-spaces',
      'churches-section',
    ])
    expect(root.querySelector('#personal-spaces .hint')?.textContent).to.contain('wedding')
    // (one card for each church, with the teams the person is on)
    const churches = Array.from(root.querySelectorAll<ChurchCard>('church-card'))
    expect(churches.map(card => card.spaces.map(space => space.name))).to.deep.equal([
      ['Sunday'],
      ['Events'],
    ])
    // (a team on no church cannot sync, and is shown as a space)
    expect(
      Array.from(root.querySelectorAll<SpaceCard>('#churches-section space-card')).map(
        card => card.space.name
      )
    ).to.deep.equal(['Old team'])
    expect(root.querySelector('#no-churches')).to.equal(null)
    expect(root.querySelector('a#join')?.getAttribute('href')).to.equal('/join')
    // (making a church needs a sign-in)
    expect(root.querySelector('a#make-church')).to.equal(null)
    el.dispatchEvent(new AccountStateEvent('no-drive'))
    await el.updateComplete
    expect(root.querySelector('a#make-church')?.getAttribute('href')).to.equal('/account/churches')
  })

  it('says what to do when there is no church yet', async () => {
    const el = await page()
    el._spaces = [await space('Own')]
    await el.updateComplete
    expect(el.shadowRoot?.querySelector('#no-churches')?.textContent).to.contain('invite link')
    expect(el.shadowRoot?.querySelector('church-card')).to.equal(null)
  })

  it('does not mark a team of a church the person is not on as the default', async () => {
    const own = await space('Own')
    const theirs = await space('Theirs')
    const { updateSpace } = await import('../src/js/space.ts')
    await updateSpace(theirs.id, {
      team: { id: 't-not-mine', role: 'writer', churchId: 'c', followed: false },
    })
    setDefaultSpaceId(theirs.id)
    try {
      const el = await page()
      expect(el._defaultId).to.not.equal(theirs.id)
      expect(el._defaultId).to.not.equal(null)
      // (and the card of a church holds none of it)
      expect(el.shadowRoot?.querySelector(`church-card`)).to.equal(null)
      expect(own.id).to.not.equal(theirs.id)
    } finally {
      setDefaultSpaceId(null)
    }
  })

  it('keeps the spaces in the order they were added, whichever is in use', async () => {
    const first = await space('First')
    await nextTimestamp()
    const second = await space('Second')
    const order = () => cards(el).map(card => card.space.id)
    await setCurrentSpace(first.id, first.name)
    const el = await page()
    expect(order().filter(id => id === first.id || id === second.id)).to.deep.equal([
      first.id,
      second.id,
    ])

    await setCurrentSpace(second.id, second.name)
    await el.load()
    await el.updateComplete
    expect(order().filter(id => id === first.id || id === second.id)).to.deep.equal([
      first.id,
      second.id,
    ])
  })

  it('hands the sign-in on to the cards', async () => {
    await space('First')
    const el = await page()
    el.shadowRoot?.querySelector('account-card')?.dispatchEvent(new AccountStateEvent('expired'))
    await el.updateComplete
    expect(cards(el).every(card => card.signIn === 'expired')).to.equal(true)
  })

  it('keeps the space asked for as the default, and marks only that one', async () => {
    const first = await space('First')
    await nextTimestamp()
    const second = await space('Second')
    const el = await page()
    const isDefault = () =>
      cards(el)
        .filter(card => card.isDefault)
        .map(card => card.space.id)
    try {
      setDefaultSpaceId(first.id)
      await el.load()
      await el.updateComplete
      expect(isDefault()).to.deep.equal([first.id])
      expect(cards(el).every(card => card.several)).to.equal(true)

      const card = must(cards(el).find(each => each.space.id === second.id))
      card.dispatchEvent(new SpaceDefaultEvent(second.id))
      await el.updateComplete
      expect(getDefaultSpaceId()).to.equal(second.id)
      expect(isDefault()).to.deep.equal([second.id])
    } finally {
      setDefaultSpaceId(null)
    }
  })

  it('reads the spaces again when a sync may have renamed one', async () => {
    const first = await space('First')
    const el = await page()
    const renamed = `Renamed ${crypto.randomUUID().slice(0, 8)}`
    await renameSpace(first.id, renamed)
    must(el.shadowRoot?.querySelector('space-card')).dispatchEvent(new SpaceSyncedEvent())
    await waitUntil(() => cards(el).some(card => card.space.name === renamed))
    expect(cards(el).some(card => card.space.name === renamed)).to.equal(true)
  })

  describe('managing a space', () => {
    it('goes to the space’s own page when asked to manage it', async () => {
      const first = await space('First')
      const el = await page()
      const went: string[] = []
      el.go = url => void went.push(url)
      must(cards(el).find(each => each.space.id === first.id)).dispatchEvent(
        new SpaceManageEvent(first.id)
      )
      expect(went).to.deep.equal([`/account/space/${first.id}`])
    })

    describe('its data', () => {
      const dataModal = (el: AccountPage) =>
        must(el.shadowRoot?.querySelector<AppModal>('app-modal'))

      it('shows the space’s data in a dialogue when asked, and nothing for a space it does not know', async () => {
        const first = await space('First')
        const el = await page()
        expect(el.shadowRoot?.querySelector('space-manager')).to.equal(null)
        must(cards(el)[0]).dispatchEvent(new SpaceDataEvent('no-such-space'))
        await el.updateComplete
        expect(el.shadowRoot?.querySelector('space-manager')).to.equal(null)
        must(cards(el).find(each => each.space.id === first.id)).dispatchEvent(
          new SpaceDataEvent(first.id)
        )
        await waitUntil(() => dataModal(el).open, 'the dialogue')
        expect(el.shadowRoot?.querySelector('space-manager')?.spaceId).to.equal(first.id)
        expect(dataModal(el).heading).to.contain('First')
      })

      it('lets go of the space when the dialogue is closed', async () => {
        const first = await space('First')
        const el = await page()
        must(cards(el)[0]).dispatchEvent(new SpaceDataEvent(first.id))
        await waitUntil(() => dataModal(el).open, 'the dialogue')
        dataModal(el).close()
        await waitUntil(() => el._data === null, 'the space to be let go')
        expect(el.shadowRoot?.querySelector('space-manager')).to.equal(null)
      })

      it('closes when the space is deleted, and starts afresh only if it was the one in use', async () => {
        const first = await space('First')
        const el = await page()
        let shown = 0
        el.show = () => void shown++
        must(cards(el)[0]).dispatchEvent(new SpaceDataEvent(first.id))
        await waitUntil(() => dataModal(el).open, 'the dialogue')
        must(el.shadowRoot?.querySelector('space-manager')).dispatchEvent(new SpaceGoneEvent(false))
        await waitUntil(() => !dataModal(el).open, 'the dialogue to close')
        expect(shown).to.equal(0)
        // (the dialogue's own close event comes a moment later: asked again straight away, it would close the new one)
        await nothingFor(100)
        must(cards(el)[0]).dispatchEvent(new SpaceDataEvent(first.id))
        await waitUntil(() => dataModal(el).open, 'the dialogue again')
        must(el.shadowRoot?.querySelector('space-manager')).dispatchEvent(new SpaceGoneEvent(true))
        expect(shown).to.equal(1)
      })

      it('stops listening when it is taken away', async () => {
        const el = await page()
        el.remove()
        el.dispatchEvent(new SpaceGoneEvent(true))
        el.dispatchEvent(new SpaceDataEvent('x'))
        expect(el._data).to.equal(null)
      })
    })
  })

  describe('teams added by themselves', () => {
    it('lists the spaces again when teams were added by itself', async () => {
      const el = await page()
      const added = await space('Added')
      expect(cards(el).map(card => card.space.id)).to.not.include(added.id)
      window.dispatchEvent(new TeamSpacesAddedEvent([added]))
      await waitUntil(() => cards(el).some(card => card.space.id === added.id), 'the new card')
    })
  })
})
