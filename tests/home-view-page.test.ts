/** The home page as it is shown: the setlists, the welcome card, and creating a setlist */
import { expect, waitUntil } from '@open-wc/testing'
import type { AppModal } from '../src/components/app-modal.ts'
import type { SetlistDetailsForm } from '../src/components/setlist-details-form.ts'
import {
  SetlistDetailsIdentifyEvent,
  SetlistDetailsSaveEvent,
} from '../src/components/setlist-details-form.ts'
import { announceDataChange } from '../src/js/data-changes.ts'
import { type ChordlessDB, getCurrentDB, openSpace } from '../src/js/db.ts'
import { setDefaultSpaceId } from '../src/js/default-space.ts'
import { forgetSync, recordSync } from '../src/js/last-sync.ts'
import { setRouter } from '../src/js/navigation.ts'
import {
  createSpace,
  deleteSpace,
  getCurrentSpace,
  setCurrentSpace,
  setSpaceReadOnly,
  updateSpace,
} from '../src/js/space.ts'
import { SyncStatusEvent, trackSync } from '../src/js/sync-status.ts'
import '../src/js/views/home-view.ts'
import { type HomeView, sharedGroup } from '../src/js/views/home-view.ts'
import { makeSetlist } from './builders.ts'
import { FakeAuthWorker, installFakeAuthWorker } from './fake-auth-worker.ts'
import { must } from './must.ts'
import { clearToasts, shownToast, suppressConsoleLogs } from './test-helpers.ts'

const { describe, it, beforeEach, afterEach } = window

suppressConsoleLogs()

describe('sharedGroup', () => {
  it('is no group for no setlists', () => {
    expect(sharedGroup([])).to.deep.equal([])
  })

  it('opens each setlist at its link, naming its leader', () => {
    const [group] = sharedGroup([
      makeSetlist({
        id: 'a',
        date: '2026-10-25',
        received: { fileId: 'file/1', leaderName: 'Ann' },
      } as never),
      makeSetlist({ id: 'b', date: '2026-10-18', songs: undefined } as never),
    ])
    expect(group.expanded).to.equal(true)
    expect(group.setlists[0].url).to.equal('/s/file%2F1')
    expect(group.setlists[0].leader).to.equal('Ann')
    expect(group.setlists[1].url).to.equal('/s/')
    expect(group.setlists[1].leader).to.equal('')
    expect(group.setlists[1].songCount).to.equal(0)
  })
})

describe('the home view', () => {
  let before: { id: string | null; name: string }
  let spaceId: string
  let db: ChordlessDB
  let outlet: HTMLElement
  let view: HomeView
  let visited: string[]

  beforeEach(async () => {
    visited = []
    setRouter({
      navigate: async (url: string) => {
        visited.push(url)
        return true
      },
    })
    before = getCurrentSpace()
    const space = await createSpace(`Home ${crypto.randomUUID().slice(0, 8)}`)
    spaceId = space.id
    await setCurrentSpace(space.id, space.name)
    db = await getCurrentDB()
    outlet = document.createElement('div')
    document.body.append(outlet)
  })

  afterEach(async () => {
    view?.remove()
    outlet.remove()
    setRouter(null)
    clearToasts()
    await setSpaceReadOnly(spaceId, false)
    await deleteSpace(spaceId)
    if (before.id) await setCurrentSpace(before.id, before.name)
  })

  async function open(
    restoredState?: HomeView['restoredState'],
    route: HomeView['route'] = { name: 'home' }
  ) {
    view = document.createElement('home-view')
    view.route = route
    view.restoredState = restoredState
    outlet.append(view)
    await view.updateComplete
    // (the setlists load after it first draws)
    const loading = () =>
      !view.querySelector('#setlist-list') || view.querySelector('status-message[state="loading"]')
    await waitUntil(() => !loading(), undefined, { timeout: 5000 })
  }
  const modal = () => must(view.querySelector<AppModal>('app-modal'))
  const form = () => must(view.querySelector<SetlistDetailsForm>('setlist-details-form'))

  it('shows only what was shared when opened as /?shared', async () => {
    await db.saveSetlist(makeSetlist({ id: 'own', date: '2001-03-04' }))
    await open(undefined, { name: 'home', shared: true })
    expect(view.querySelector('setlist-group')).to.equal(null)
  })

  it('shows a setlist a sync saved, or removed, without being reopened', async () => {
    await db.saveSetlist(makeSetlist({ id: 'a', date: '2001-03-04' }))
    await open()
    const rows = () =>
      [...view.querySelectorAll('setlist-group')].flatMap(group =>
        (group as HTMLElement & { setlists: { id: string }[] }).setlists.map(s => s.id)
      )
    expect(rows()).to.deep.equal(['a'])

    await db.saveSetlist(makeSetlist({ id: 'b', date: '2001-04-04' }))
    announceDataChange({ spaceId, kind: 'setlist', ids: ['b'], origin: 'sync' })
    await waitUntil(() => rows().length === 2, 'the setlist the sync saved')
    expect(rows()).to.have.members(['a', 'b'])

    await db.deleteSetlist('a')
    announceDataChange({ spaceId, kind: 'setlist', ids: ['a'], origin: 'sync' })
    await waitUntil(() => !rows().includes('a'), 'the setlist the sync removed to go')
    expect(rows()).to.deep.equal(['b'])
  })

  it('shows the welcome card to someone with no setlists', async () => {
    await open()
    expect(view.querySelector('welcome-card')).to.not.equal(null)
    expect(view.querySelector('setlist-group')).to.equal(null)
  })

  describe('a space with no setlists that is not a new user’s', () => {
    afterEach(() => forgetSync(spaceId))
    const emptyText = () =>
      view
        .querySelector('empty-space')
        ?.shadowRoot?.querySelector('status-message')
        ?.getAttribute('message') ?? ''
    const asTeam = () =>
      updateSpace(spaceId, {
        team: { id: 'space-home1234', role: 'writer' },
        rootRef: 'space-home1234',
      })

    it('says a team’s files are being fetched, not the welcome, and shows the setlists when they are in', async () => {
      await asTeam()
      let finish = () => {}
      const syncing = trackSync(
        spaceId,
        () =>
          new Promise<void>(resolve => {
            finish = resolve
          })
      )
      view = document.createElement('home-view')
      view.route = { name: 'home' }
      outlet.append(view)
      await waitUntil(() => view.querySelector('empty-space'), 'the empty space')
      await waitUntil(() => emptyText().includes('Getting'), 'the sync to show')
      expect(view.querySelector('welcome-card')).to.equal(null)

      // (the setlists come in as the sync goes on, as they do from Drive)
      await db.saveSetlist(makeSetlist({ id: 'fetched', date: '2001-03-04' }))
      announceDataChange({ spaceId, kind: 'setlist', ids: ['fetched'], origin: 'sync' })
      finish()
      await syncing
      await waitUntil(() => view.querySelector('setlist-group'), 'the setlists')
      expect(view.querySelector('empty-space')).to.equal(null)
    })

    it('says a team that has been fetched has no setlists, and offers to fetch one that has not', async () => {
      await asTeam()
      await open()
      expect(view.querySelector('welcome-card')).to.equal(null)
      expect(emptyText()).to.contain('have not been fetched')

      recordSync(spaceId)
      window.dispatchEvent(new SyncStatusEvent(spaceId))
      await waitUntil(() => emptyText().includes('has no setlists yet'), 'the empty team')
    })

    const emptyRoot = () => must(view.querySelector('empty-space')?.shadowRoot)
    const emptyDetail = () =>
      emptyRoot().querySelector('status-message')?.getAttribute('detail') ?? ''

    it('says what an empty team is for, and creates its first setlist from there', async () => {
      await asTeam()
      recordSync(spaceId)
      await open()
      await waitUntil(() =>
        view.querySelector('empty-space')?.shadowRoot?.querySelector('status-message')
      )
      expect(emptyDetail()).to.contain('shared with everyone')
      expect(emptyRoot().textContent).to.not.contain('Sign in')
      ;(emptyRoot().querySelector('#create-first-setlist') as HTMLButtonElement).click()
      await waitUntil(() => modal().open, 'the form to be shown')
    })

    it('offers a reader of an empty team no way to create a setlist', async () => {
      await updateSpace(spaceId, {
        team: { id: 'space-home1234', role: 'reader' },
        rootRef: 'space-home1234',
      })
      recordSync(spaceId)
      await open()
      await waitUntil(() =>
        view.querySelector('empty-space')?.shadowRoot?.querySelector('status-message')
      )
      expect(emptyDetail()).to.contain('When a leader creates one')
      expect(emptyRoot().querySelector('#create-first-setlist')).to.equal(null)
    })

    it('shows the welcome card for a Personal space that has been fetched and has no setlists', async () => {
      recordSync(spaceId)
      await open()
      expect(view.querySelector('empty-space')).to.equal(null)
      const card = must(view.querySelector('welcome-card'))
      await waitUntil(() => card.shadowRoot?.querySelector('#welcome-create button'), 'the card')
      ;(must(card.shadowRoot).querySelector('#welcome-create button') as HTMLButtonElement).click()
      await waitUntil(() => modal().open, 'the form to be shown')
    })

    it('ignores the sync of another space', async () => {
      await open()
      const before = view.querySelector('welcome-card')
      window.dispatchEvent(new SyncStatusEvent('another-space'))
      await new Promise(resolve => setTimeout(resolve, 30))
      expect(view.querySelector('welcome-card')).to.equal(before)
    })
  })

  it('shows current and upcoming setlists before collapsed past years, remembering which were opened', async () => {
    await db.saveSetlist(makeSetlist({ id: 'now', date: '2099-01-04' }))
    await db.saveSetlist(makeSetlist({ id: 'earlier', date: '2002-01-04' }))
    await db.saveSetlist(makeSetlist({ id: 'old', date: '2001-03-04' }))
    await open()
    const groups = [...view.querySelectorAll('setlist-group')] as Array<
      HTMLElement & { year: string; expanded: boolean }
    >
    expect(groups.map(group => group.year)).to.deep.equal(['Current and upcoming', '2002', '2001'])
    expect(groups.map(group => group.expanded)).to.deep.equal([true, false, false])
    expect(view.querySelector('.history-groups h2')?.textContent).to.equal('Past setlists')
    view.remove()

    await open({ expanded: { '2001': true, 'Current and upcoming': false } })
    const again = [...view.querySelectorAll('setlist-group')] as Array<
      HTMLElement & { expanded: boolean }
    >
    expect(again.map(group => group.expanded)).to.deep.equal([false, false, true])
  })

  it('shows no history heading when every setlist is upcoming', async () => {
    await db.saveSetlist(makeSetlist({ id: 'future', date: '2099-01-04' }))
    await open()
    expect([...view.querySelectorAll('setlist-group')].map(group => group.year)).to.deep.equal([
      'Current and upcoming',
    ])
    expect(view.querySelector('.history-groups')).to.equal(null)
  })

  it('keeps which years are open, and the scroll, for when it is come back to', async () => {
    await db.saveSetlist(makeSetlist({ id: 'a', date: '2001-03-04' }))
    await open()
    const state = view.captureViewState()
    expect(state.expanded).to.deep.equal({ '2001': false })
    expect(state).to.have.property('scroll')
  })

  it('says so when the setlists cannot be read', async () => {
    const real = Object.getPrototypeOf(db).getAllSetlists
    Object.getPrototypeOf(db).getAllSetlists = () => Promise.reject(new Error('no db'))
    try {
      await open()
    } finally {
      Object.getPrototypeOf(db).getAllSetlists = real
    }
    expect(view.querySelector('status-message[state="error"]')).to.not.equal(null)
  })

  it('still offers a way to create a setlist in a view-only space', async () => {
    await setSpaceReadOnly(spaceId, true)
    await open()
    expect(view.querySelector('#create-setlist-button')).to.not.equal(null)
  })

  describe('tabs, one for each team and the Personal space', () => {
    const made: string[] = []
    afterEach(async () => {
      for (const id of made.splice(0)) await deleteSpace(id)
      setDefaultSpaceId(null)
    })

    /** A team of a church on this device, with a setlist of its own */
    async function team(
      name: string,
      setlistId: string,
      extra: Partial<Parameters<typeof updateSpace>[1]> = {}
    ) {
      const space = await createSpace(`${name} ${crypto.randomUUID().slice(0, 8)}`)
      made.push(space.id)
      await updateSpace(space.id, {
        team: { id: `t-${space.id}`, role: 'writer', churchId: 'church-1', followed: true },
        ...extra,
      })
      const teamDb = await openSpace(space.id)
      try {
        await teamDb.saveSetlist(makeSetlist({ id: setlistId, date: '2001-05-06' }))
      } finally {
        teamDb.db?.close()
      }
      return space
    }
    const tabs = () =>
      [...view.querySelectorAll('home-tabs')].flatMap(el => [
        ...(el.shadowRoot?.querySelectorAll('[role="tab"]') ?? []),
      ])
    const labels = () => tabs().map(tab => tab.textContent?.trim())
    const rows = () =>
      [...view.querySelectorAll('setlist-group')].flatMap(group =>
        (group as HTMLElement & { setlists: { id: string }[] }).setlists.map(s => s.id)
      )

    it('draws none for one space', async () => {
      await db.saveSetlist(makeSetlist({ id: 'mine', date: '2001-03-04' }))
      await open()
      expect(tabs()).to.have.length(0)
      expect(rows()).to.deep.equal(['mine'])
    })

    it('has a tab for each, the default first and shown', async () => {
      await db.saveSetlist(makeSetlist({ id: 'mine', date: '2001-03-04' }))
      const sunday = await team('Sunday', 'sunday-1')
      const youth = await team('Youth', 'youth-1')
      setDefaultSpaceId(youth.id)

      await open()

      expect(labels()[0]).to.contain('Youth')
      expect(labels()).to.have.length(3)
      expect(labels().some(label => label?.includes('Sunday'))).to.equal(true)
      expect(tabs()[0].getAttribute('aria-selected')).to.equal('true')
      // (only the setlists of the tab in view)
      expect(rows()).to.deep.equal(['youth-1'])
      expect(sunday.id).to.not.equal(youth.id)
    })

    it('has no tab for a team of a church that the person is not on, and does not offer it for a new setlist', async () => {
      await db.saveSetlist(makeSetlist({ id: 'mine', date: '2001-03-04' }))
      const mine = await team('Sunday', 'sunday-1')
      const theirs = await team('Youth', 'youth-1', {
        team: { id: 't-theirs', role: 'writer', churchId: 'church-1', followed: false },
      })
      setDefaultSpaceId(theirs.id)

      await open()

      // (the default is one of the person's: a team they are not on is nobody's default)
      expect(labels().some(label => label?.includes('Youth'))).to.equal(false)
      expect(labels()[0]).to.contain('Sunday')
      expect(rows()).to.deep.equal(['sunday-1'])
      view.querySelector<HTMLButtonElement>('#create-setlist-button')?.click()
      await waitUntil(() => modal().open === true)
      const options = [
        ...(view.querySelectorAll<HTMLOptionElement>('#create-setlist-space option') ?? []),
      ]
      expect(options.map(option => option.value)).to.not.include(theirs.id)
      expect(options.map(option => option.value)).to.include(mine.id)
    })

    it('shows another tab’s setlists when it is chosen, and keeps which for when it is come back to', async () => {
      await db.saveSetlist(makeSetlist({ id: 'mine', date: '2001-03-04' }))
      const sunday = await team('Sunday', 'sunday-1')
      setDefaultSpaceId(sunday.id)
      await open()
      expect(rows()).to.deep.equal(['sunday-1'])

      const personal = must(tabs().find(tab => tab.textContent?.includes('Home')))
      ;(personal as HTMLElement).click()
      await waitUntil(() => rows().includes('mine'), 'the Personal setlists')
      expect(rows()).to.deep.equal(['mine'])
      expect(view.captureViewState().tab).to.equal(spaceId)

      view.remove()
      await open({ tab: spaceId })
      expect(rows()).to.deep.equal(['mine'])
    })

    it('starts a new setlist in the tab in view', async () => {
      const sunday = await team('Sunday', 'sunday-1')
      setDefaultSpaceId(sunday.id)
      await open()
      const personal = must(tabs().find(tab => tab.textContent?.includes('Home')))
      ;(personal as HTMLElement).click()
      await waitUntil(() => rows().length === 0 || !rows().includes('sunday-1'), 'the tab')

      view.querySelector<HTMLButtonElement>('#create-setlist-button')?.click()
      await waitUntil(() => modal().open === true)
      const select = must(view.querySelector<HTMLSelectElement>('#create-setlist-space'))
      expect(select.value).to.equal(spaceId)
    })
  })

  describe('creating a setlist', () => {
    it('opens a form with next Sunday’s service, led by the user', async () => {
      await open()
      view.querySelector<HTMLButtonElement>('#create-setlist-button')?.click()
      await waitUntil(() => modal().open === true)
      expect(modal().open).to.equal(true)
      expect(form().setlist?.time).to.equal('10:30')
      expect(new Date(`${form().setlist?.date}T12:00`).getDay()).to.equal(0)
    })

    it('is led by the user who is signed in, who is recorded as having made it', async () => {
      const auth = installFakeAuthWorker(new FakeAuthWorker())
      auth.worker.stored = {
        blob: 'blob',
        metadata: {
          user: {
            name: 'Ann Smith',
            email: 'ann@example.com',
            picture: null,
            given_name: null,
            family_name: null,
            sub: 's',
          },
        },
        updated_at: 'now',
      }
      try {
        await open()
        view.querySelector<HTMLButtonElement>('#create-setlist-button')?.click()
        await waitUntil(
          () => form().people.some(person => person.emails.includes('ann@example.com')),
          'the people to be offered'
        )
        const ann = must(form().people.find(person => person.emails.includes('ann@example.com')))
        expect(ann.name).to.equal('Ann Smith')
        expect(form().setlist?.leaderId).to.equal(ann.id)
        form().dispatchEvent(
          new SetlistDetailsSaveEvent({
            date: '2026-11-08',
            time: '',
            type: 'Other',
            name: 'By Ann',
            leaderId: ann.id,
          })
        )
        await waitUntil(
          async () => (await db.getAllSetlists()).length > 0,
          'the setlist to be saved'
        )
        const [saved] = await db.getAllSetlists()
        expect(saved.createdBy).to.equal('ann@example.com')
        expect(saved.leaderId).to.equal(ann.id)
      } finally {
        auth.uninstall()
      }
    })

    it('asks which of the people the user is when it cannot tell, and leads by the answer', async () => {
      const auth = installFakeAuthWorker(new FakeAuthWorker())
      auth.worker.stored = {
        blob: 'blob',
        metadata: {
          user: {
            name: 'Dee Question',
            email: 'dee@home.org',
            picture: null,
            given_name: null,
            family_name: null,
            sub: 's',
          },
        },
        updated_at: 'now',
      }
      await db.savePeople([
        {
          id: 'dee-at-work',
          name: 'Dee Question',
          emails: ['dee@work.org'],
          modifiedDate: new Date().toISOString(),
        },
      ])
      try {
        await open()
        view.querySelector<HTMLButtonElement>('#create-setlist-button')?.click()
        await waitUntil(() => form().askWho === true)
        expect(form().askWho).to.equal(true)
        expect(form().setlist?.leaderId).to.equal('')

        form().dispatchEvent(new SetlistDetailsIdentifyEvent('dee-at-work'))
        await waitUntil(() => form().meId === 'dee-at-work', 'the answer to be taken')

        expect(form().askWho).to.equal(false)
        expect(form().meId).to.equal('dee-at-work')
        expect(form().setlist?.leaderId).to.equal('dee-at-work')
      } finally {
        auth.uninstall()
        localStorage.removeItem(`chordless:me:${spaceId}`)
      }
    })

    it('saves it, and goes to it', async () => {
      await open()
      view.querySelector<HTMLButtonElement>('#create-setlist-button')?.click()
      await waitUntil(() => modal().open, 'the form to be shown')
      form().dispatchEvent(
        new SetlistDetailsSaveEvent({
          date: '2026-11-01',
          time: '10:30',
          type: 'Church Service',
          name: 'Created',
          leaderId: '',
        })
      )
      await waitUntil(() => visited.length === 1)
      expect(visited).to.have.length(1)
      expect(visited[0]).to.match(/^\/setlist\//)
      expect((await db.getAllSetlists()).map(setlist => setlist.name)).to.deep.equal(['Created'])
    })

    it('goes to the default space, and to another when the form says so', async () => {
      const other = await createSpace(`Other ${crypto.randomUUID().slice(0, 8)}`)
      await updateSpace(other.id, { team: { id: 'space-home0001', role: 'writer' } })
      setDefaultSpaceId(spaceId)
      try {
        await open()
        view.querySelector<HTMLButtonElement>('#create-setlist-button')?.click()
        await waitUntil(() => modal().open, 'the form to be shown')
        const picker = must(view.querySelector<HTMLSelectElement>('#create-setlist-space'))
        expect(picker.value).to.equal(spaceId)
        picker.value = other.id
        picker.dispatchEvent(new Event('change'))
        form().dispatchEvent(
          new SetlistDetailsSaveEvent({
            date: '2026-11-01',
            time: '10:30',
            type: 'Church Service',
            name: 'Elsewhere',
            leaderId: '',
          })
        )
        await waitUntil(() => visited.length === 1)
        expect((await db.getAllSetlists()).map(setlist => setlist.name)).to.deep.equal([])
        expect(
          (await (await openSpace(other.id)).getAllSetlists()).map(setlist => setlist.name)
        ).to.deep.equal(['Elsewhere'])
      } finally {
        setDefaultSpaceId(null)
        await deleteSpace(other.id)
      }
    })

    it('says so when it cannot be saved', async () => {
      await open()
      const real = Object.getPrototypeOf(db).saveSetlist
      Object.getPrototypeOf(db).saveSetlist = () => Promise.reject(new Error('disk full'))
      try {
        form().dispatchEvent(
          new SetlistDetailsSaveEvent({
            date: '2026-11-01',
            time: '',
            type: 'Other',
            name: '',
            leaderId: '',
          })
        )
        await waitUntil(() => shownToast(), 'the failure to be told')
      } finally {
        Object.getPrototypeOf(db).saveSetlist = real
      }
      expect(shownToast()).to.include({
        message: "Couldn't create the setlist.",
        kind: 'error',
        details: 'disk full',
      })
      expect(visited).to.deep.equal([])
    })

    it('makes the setlist when Try again is pressed once it can be saved', async () => {
      await open()
      const real = Object.getPrototypeOf(db).saveSetlist
      Object.getPrototypeOf(db).saveSetlist = () => Promise.reject(new Error('disk full'))
      try {
        form().dispatchEvent(
          new SetlistDetailsSaveEvent({
            date: '2026-11-01',
            time: '',
            type: 'Other',
            name: '',
            leaderId: '',
          })
        )
        await waitUntil(() => shownToast(), 'the failure to be told')
      } finally {
        Object.getPrototypeOf(db).saveSetlist = real
      }

      must(shownToast()?.action).run()
      await waitUntil(() => visited.length > 0, 'the setlist to be made and gone to')

      expect(visited).to.have.length(1)
      expect(visited[0]).to.match(/^\/setlist\//)
    })
  })
})
