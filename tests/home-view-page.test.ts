/** The home page as it is shown: the setlists, the welcome card, and creating a setlist */

import { expect } from '@open-wc/testing'
import type { AppModal } from '../src/components/app-modal.ts'
import type { SetlistDetailsForm } from '../src/components/setlist-details-form.ts'
import {
  SetlistDetailsIdentifyEvent,
  SetlistDetailsSaveEvent,
} from '../src/components/setlist-details-form.ts'
import { openDefaultSpace } from '../src/js/all-spaces.ts'
import { announceDataChange } from '../src/js/data-changes.ts'
import { ChordlessDB, openSpace } from '../src/js/db.ts'
import { getDefaultSpaceId, setDefaultSpaceId } from '../src/js/default-space.ts'
import { forgetSync, recordSync } from '../src/js/last-sync.ts'
import { setRouter } from '../src/js/navigation.ts'
import { SHARED_DB_ID } from '../src/js/share-receiver.ts'
import { createSpace, deleteSpace, setSpaceReadOnly, updateSpace } from '../src/js/space.ts'
import { SyncStatusEvent, trackSync } from '../src/js/sync-status.ts'
import { toLocalDateString } from '../src/js/utils/date-utils.ts'
import '../src/js/views/home-view.ts'
import { type HomeView, sharedRow } from '../src/js/views/home-view.ts'
import { makeSetlist } from './builders.ts'
import { FakeAuthWorker, installFakeAuthWorker } from './fake-auth-worker.ts'
import { must } from './must.ts'
import {
  clearToasts,
  deleteDatabase,
  shownToast,
  suppressConsoleLogs,
  waitUntil,
} from './test-helpers.ts'

const { describe, it, beforeEach, afterEach } = window

suppressConsoleLogs()

describe('sharedRow', () => {
  it('opens each setlist at its link, naming its leader', () => {
    const a = sharedRow(
      makeSetlist({
        id: 'a',
        date: '2026-10-25',
        received: { fileId: 'file/1', leaderName: 'Ann' },
      } as never)
    )
    const b = sharedRow(makeSetlist({ id: 'b', date: '2026-10-18', songs: undefined } as never))
    expect(a.url).to.equal('/s/file%2F1')
    expect(a.leader).to.equal('Ann')
    expect(b.url).to.equal('/s/')
    expect(b.leader).to.equal('')
    expect(b.songCount).to.equal(0)
  })
})

describe('the home view', () => {
  let before: string | null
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
    before = getDefaultSpaceId()
    const space = await createSpace(`Home ${crypto.randomUUID().slice(0, 8)}`)
    spaceId = space.id
    setDefaultSpaceId(space.id)
    db = await openDefaultSpace()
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
    setDefaultSpaceId(before)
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

  const groups = () =>
    [...view.querySelectorAll('setlist-group')] as Array<
      HTMLElement & { heading: string; expanded: boolean }
    >

  it('shows current and upcoming setlists before the months, the older ones closed, remembering which were opened', async () => {
    await db.saveSetlist(makeSetlist({ id: 'now', date: '2099-01-04' }))
    await db.saveSetlist(makeSetlist({ id: 'earlier', date: '2002-01-04' }))
    await db.saveSetlist(makeSetlist({ id: 'old', date: '2001-03-04' }))
    await open()
    expect(groups().map(group => group.dataset.key)).to.deep.equal([
      'upcoming',
      '2002-01',
      '2001-03',
    ])
    expect(groups()[0].heading).to.equal('Current and upcoming')
    expect(groups().map(group => group.expanded)).to.deep.equal([true, false, false])
    view.remove()

    await open({ expanded: { '2001-03': true, upcoming: false } })
    expect(groups().map(group => group.expanded)).to.deep.equal([false, false, true])
  })

  it('opens the months of the last two calendar months', async () => {
    const now = new Date()
    const thisMonth = toLocalDateString(now).slice(0, 8)
    await db.saveSetlist(makeSetlist({ id: 'recent', date: `${thisMonth}01` }))
    await db.saveSetlist(makeSetlist({ id: 'old', date: '2001-03-04' }))
    await open()
    expect(groups().map(group => group.expanded)).to.deep.equal([true, false])
  })

  it('loads the months before as the end of the list is reached, and remembers how many', async () => {
    for (let month = 1; month <= 12; month++)
      await db.saveSetlist(
        makeSetlist({ id: `m${month}`, date: `2001-${String(month).padStart(2, '0')}-04` })
      )
    await open()
    expect(groups().length).to.be.at.least(2)
    // (scrolling to the end of the list, as a person does, until there is no more)
    await waitUntil(() => {
      view.querySelector('.more')?.scrollIntoView()
      return groups().length === 12
    }, 'every month to load')
    expect(view.querySelector('.more')).to.equal(null)
    expect(view.captureViewState().months).to.be.at.least(12)

    view.remove()
    await open({ months: 12 })
    expect(groups()).to.have.length(12)
  })

  it('files a setlist with no date under its own group at the end', async () => {
    await db.saveSetlist(makeSetlist({ id: 'dated', date: '2001-03-04' }))
    await db.saveSetlist(makeSetlist({ id: 'undated', date: 'someday' }))
    await open()
    expect(groups().map(group => group.dataset.key)).to.deep.equal(['2001-03', 'unknown'])
  })

  it('keeps which groups were changed, and the scroll, for when it is come back to', async () => {
    await db.saveSetlist(makeSetlist({ id: 'a', date: '2001-03-04' }))
    await open()
    const state = view.captureViewState()
    expect(state.expanded).to.deep.equal({ '2001-03': false })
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

  describe('chips, one for each team and the Personal space, and all their setlists in one list', () => {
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
    const chips = () =>
      [...view.querySelectorAll('home-filter')].flatMap(el => [
        ...(el.shadowRoot?.querySelectorAll('button') ?? []),
      ])
    const labels = () => chips().map(chip => chip.textContent?.trim())
    const rows = () =>
      [...view.querySelectorAll('setlist-group')].flatMap(group =>
        (group as HTMLElement & { setlists: { id: string }[] }).setlists.map(s => s.id)
      )
    const tags = () =>
      [...view.querySelectorAll('setlist-group')].flatMap(group =>
        [...(group.shadowRoot?.querySelectorAll('.setlist-space') ?? [])].map(tag =>
          tag.textContent?.trim()
        )
      )

    it('draws no chips and no tags for one space', async () => {
      await db.saveSetlist(makeSetlist({ id: 'mine', date: '2001-03-04' }))
      await open()
      expect(chips()).to.have.length(0)
      expect(tags()).to.have.length(0)
      expect(rows()).to.deep.equal(['mine'])
    })

    it('lists every place’s setlists together, each tagged with its place, with a chip for each place after All', async () => {
      await db.saveSetlist(makeSetlist({ id: 'mine', date: '2001-03-04' }))
      const sunday = await team('Sunday', 'sunday-1')
      const youth = await team('Youth', 'youth-1')
      setDefaultSpaceId(youth.id)

      await open()

      expect(labels()[0]).to.equal('All')
      expect(labels()[1]).to.contain('Youth')
      expect(labels()).to.have.length(4)
      expect(labels().some(label => label?.includes('Sunday'))).to.equal(true)
      expect(chips()[0].getAttribute('aria-pressed')).to.equal('true')
      expect(rows()).to.have.members(['mine', 'sunday-1', 'youth-1'])
      expect(tags()).to.have.length(3)
      expect(tags().some(tag => tag?.includes('Youth'))).to.equal(true)
      expect(sunday.id).to.not.equal(youth.id)
    })

    /** A setlist received by link, as it is kept on the device */
    async function received(id: string) {
      const shared = new ChordlessDB(SHARED_DB_ID)
      await shared.init()
      try {
        await shared.saveSetlist(
          makeSetlist({
            id,
            date: '2001-07-08',
            received: { fileId: `file-${id}`, key: 'k', etag: 'e', expires: '2099-01-01' },
          } as never)
        )
      } finally {
        shared.db?.close()
      }
    }

    it('lists what was shared with the person among the rest, tagged Shared, with a chip of its own', async () => {
      await received('theirs')
      // Keep the personal and team setlists in the same month so both load at first.
      await db.saveSetlist(makeSetlist({ id: 'mine', date: '2001-05-07' }))
      await team('Sunday', 'sunday-1')
      try {
        await open()
        expect(rows()).to.have.members(['mine', 'sunday-1', 'theirs'])
        expect(tags().some(tag => tag === 'Shared with me')).to.equal(true)
        must(chips().find(chip => chip.textContent?.includes('Shared'))).click()
        await waitUntil(() => rows().length === 1, 'the Shared setlists')
        expect(rows()).to.deep.equal(['theirs'])
        expect(view.captureViewState().filter).to.equal('shared')
      } finally {
        await deleteDatabase(SHARED_DB_ID)
      }
    })

    it('shows only what was shared when opened as /?shared', async () => {
      await received('theirs')
      await db.saveSetlist(makeSetlist({ id: 'mine', date: '2001-03-04' }))
      try {
        await open(undefined, { name: 'home', shared: true })
        expect(rows()).to.deep.equal(['theirs'])
      } finally {
        await deleteDatabase(SHARED_DB_ID)
      }
    })

    it('has no chip for a team of a church that the person is not on, and does not offer it for a new setlist', async () => {
      await db.saveSetlist(makeSetlist({ id: 'mine', date: '2001-03-04' }))
      const mine = await team('Sunday', 'sunday-1')
      const theirs = await team('Youth', 'youth-1', {
        team: { id: 't-theirs', role: 'writer', churchId: 'church-1', followed: false },
      })
      setDefaultSpaceId(theirs.id)

      await open()

      expect(labels().some(label => label?.includes('Youth'))).to.equal(false)
      expect(labels()[1]).to.contain('Sunday')
      expect(rows()).to.have.members(['mine', 'sunday-1'])
      view.querySelector<HTMLButtonElement>('#create-setlist-button')?.click()
      await waitUntil(() => modal().open === true)
      const options = [
        ...(view.querySelectorAll<HTMLOptionElement>('#create-setlist-space option') ?? []),
      ]
      expect(options.map(option => option.value)).to.not.include(theirs.id)
      expect(options.map(option => option.value)).to.include(mine.id)
    })

    it('shows one place’s setlists when its chip is chosen, goes back to All on a second tap, and keeps which for when it is come back to', async () => {
      await db.saveSetlist(makeSetlist({ id: 'mine', date: '2001-03-04' }))
      const sunday = await team('Sunday', 'sunday-1')
      setDefaultSpaceId(sunday.id)
      await open()
      expect(rows()).to.have.members(['mine', 'sunday-1'])

      const personal = must(chips().find(chip => chip.textContent?.includes('Personal')))
      personal.click()
      await waitUntil(() => rows().length === 1, 'the Personal setlists')
      expect(rows()).to.deep.equal(['mine'])
      expect(view.captureViewState().filter).to.equal(spaceId)

      view.remove()
      await open({ filter: spaceId })
      expect(rows()).to.deep.equal(['mine'])

      must(chips().find(chip => chip.textContent?.includes('Personal'))).click()
      await waitUntil(() => rows().length === 2, 'All')
    })

    it('starts a new setlist in the place chosen', async () => {
      const sunday = await team('Sunday', 'sunday-1')
      setDefaultSpaceId(sunday.id)
      await open()
      must(chips().find(chip => chip.textContent?.includes('Personal'))).click()
      await waitUntil(() => !rows().includes('sunday-1'), 'the chip')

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
