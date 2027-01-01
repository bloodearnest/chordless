/**
 * One space's card on Account and Teams: what it says of the space, and its Sync. The spaces
 * are real ones in the spaces database.
 */
import { expect, fixture, html } from '@open-wc/testing'
import {
  type SpaceCard,
  SpaceColourEvent,
  SpaceDataEvent,
  SpaceDefaultEvent,
  SpaceManageEvent,
  SpaceSyncedEvent,
} from '../src/components/space-card.ts'
import '../src/components/space-card.ts'
import type { SignInState } from '../src/js/account/google-auth.ts'
import type { Space } from '../src/js/data-types.ts'
import { ChordlessDB } from '../src/js/db.ts'
import { addChart } from '../src/js/library/song-add.ts'
import { createSpace, deleteSpace, updateSpace } from '../src/js/spaces/space.ts'
import { forgetSync, recordSync } from '../src/js/sync/last-sync.ts'
import { makeSetlist } from './builders.ts'
import { installFakeAuthWorker } from './fake-auth-worker.ts'
import { must } from './must.ts'
import { suppressConsoleLogs, waitUntil } from './test-helpers.ts'

const { describe, it, beforeEach, afterEach } = window

suppressConsoleLogs()

describe('space-card', () => {
  let uninstallWorker: () => void
  let space: Space
  const made: string[] = []
  const server = { libraryId: 'library', movedAt: '2026-11-25T10:00:00.000Z' }

  beforeEach(async () => {
    ;({ uninstall: uninstallWorker } = installFakeAuthWorker())
    space = await make(`Card ${crypto.randomUUID().slice(0, 8)}`)
  })

  afterEach(async () => {
    uninstallWorker()
    for (const id of made.splice(0)) {
      forgetSync(id)
      await deleteSpace(id).catch(() => {})
    }
  })

  /** A space with a song and a setlist in it */
  async function make(name: string, updates: Partial<Space> = {}): Promise<Space> {
    const created = await createSpace(name)
    made.push(created.id)
    const db = new ChordlessDB(created.id)
    await db.init()
    await addChart(db, '{title: Alpha}\n{key: G}\n[G]Alpha line', {
      versionLabel: 'Original',
      importSource: 'test',
      makeDefault: 'first',
    })
    await db.saveSetlist(makeSetlist({ id: `list-${crypto.randomUUID()}`, date: '2026-12-06' }))
    db.db?.close()
    return Object.keys(updates).length ? updateSpace(created.id, updates) : created
  }

  async function card(
    signIn: SignInState | null,
    options: { current?: boolean; space?: Space } = {}
  ) {
    const el = await fixture<SpaceCard>(
      html`<space-card .space=${options.space ?? space} .signIn=${signIn} ?current=${options.current}></space-card>`
    )
    await waitUntil(() => el._summary)
    await el.updateComplete
    return el
  }
  const text = (el: SpaceCard) => (el.shadowRoot?.textContent ?? '').replace(/\s+/g, ' ')
  const button = (el: SpaceCard, id: string) =>
    el.shadowRoot?.querySelector<HTMLButtonElement>(`#${id}`)

  const labels = (el: SpaceCard) =>
    Array.from(el.shadowRoot?.querySelectorAll('.chip') ?? []).map(chip => chip.textContent?.trim())

  it('names the space, labels it Personal, and says how much is in it', async () => {
    const el = await card('signed-out')
    expect(el.shadowRoot?.querySelector('.title')?.textContent).to.equal('Personal')
    expect(labels(el)).to.deep.equal([])
    expect(text(el)).to.not.contain('~')
    expect(text(el)).to.match(/1 song · 1 setlist · about \d+ B/)
  })

  it('says nothing of Google Drive on a Team, which syncs through the Worker', async () => {
    const team = await make(`Team ${crypto.randomUUID().slice(0, 8)}`, {
      team: { id: 't-7', role: 'writer' },
    })
    const theirs = await card('signed-in', { space: team })
    expect(button(theirs, 'connect-drive')).to.equal(null)
    expect(button(theirs, 'disconnect-drive')).to.equal(null)
    expect(text(theirs)).to.not.contain('Google Drive')
  })

  it('shows the CCLI licence number when the space has one, and nothing when it has none', async () => {
    expect(text(await card('signed-out'))).to.not.contain('CCLI licence')
    const licensed = await make(`Licensed ${crypto.randomUUID().slice(0, 6)}`, {
      ccliLicence: '471102',
    })
    expect(text(await card('signed-out', { space: licensed }))).to.contain('CCLI licence 471102')
  })

  it('puts the labels after the name on the left', async () => {
    const team = await make(`Team ${crypto.randomUUID().slice(0, 8)}`, {
      team: { id: 't-9', role: 'writer' },
    })
    const el = await card('signed-in', { space: team })
    const box = (selector: string) =>
      must(el.shadowRoot?.querySelector(selector)).getBoundingClientRect()
    const chips = Array.from(el.shadowRoot?.querySelectorAll('.chip') ?? []).map(chip =>
      chip.getBoundingClientRect()
    )
    const title = box('.title')
    expect(chips).to.have.length(2)
    expect(chips[0].left).to.be.greaterThan(title.right - 1)
    expect(chips[1].left).to.be.greaterThan(chips[0].right - 1)
  })

  it('labels nothing for a personal space that is still called Personal', async () => {
    const plain = await make('Personal')
    const el = await card('signed-out', { space: plain })
    expect(labels(el)).to.deep.equal([])
  })

  it('says which space is the default, and offers the others to be made so, when there is a choice', async () => {
    const handle = async (props: { isDefault?: boolean; several?: boolean }) => {
      const el = await fixture<SpaceCard>(
        html`<space-card .space=${space} .signIn=${'signed-out'} ?isDefault=${props.isDefault} ?several=${props.several}></space-card>`
      )
      await waitUntil(() => el._summary)
      await el.updateComplete
      return el
    }
    // (with one space there is nothing to choose)
    const alone = await handle({ isDefault: true })
    expect(labels(alone)).to.deep.equal([])
    expect(button(alone, 'make-default')).to.equal(null)

    const chosen = await handle({ isDefault: true, several: true })
    expect(labels(chosen)).to.deep.equal(['Default'])
    expect(button(chosen, 'make-default')).to.equal(null)

    const other = await handle({ several: true })
    expect(labels(other)).to.deep.equal([])
    let asked = ''
    other.addEventListener(SpaceDefaultEvent.type, event => {
      asked = (event as SpaceDefaultEvent).spaceId
    })
    must(button(other, 'make-default')).click()
    expect(asked).to.equal(space.id)
  })

  it('has Manage Users, which asks the page to go to the space’s own page, and Manage Data, which asks for its data', async () => {
    const team = await make(`Team ${crypto.randomUUID().slice(0, 8)}`, {
      team: { id: 't-manage', role: 'writer' },
    })
    const el = await card('signed-out', { space: team })
    const asked: string[] = []
    el.addEventListener(SpaceManageEvent.type, event =>
      asked.push((event as SpaceManageEvent).spaceId)
    )
    const data: string[] = []
    el.addEventListener(SpaceDataEvent.type, event => data.push((event as SpaceDataEvent).spaceId))
    expect(must(button(el, 'manage')).textContent?.trim()).to.equal('Manage Users')
    expect(must(button(el, 'manage-data')).textContent?.trim()).to.equal('Manage Data')
    must(button(el, 'manage')).click()
    must(button(el, 'manage-data')).click()
    expect(asked).to.deep.equal([team.id])
    expect(data).to.deep.equal([team.id])
    // (its data, leaders and people are all there: no button of their own here)
    expect(button(el, 'leaders')).to.equal(null)
    expect(button(el, 'users')).to.equal(null)
  })

  it('shows a sync made by itself, not only one from its button', async () => {
    const el = await card('signed-in')
    forgetSync(space.id)
    el._readSyncedAt()
    await el.updateComplete
    expect(text(el)).to.contain('Not synced yet')
    recordSync(space.id)
    el._readSyncedAt()
    await el.updateComplete
    expect(text(el)).to.contain('Synced Just now')
  })

  it('has no Manage Users for a Personal space: nobody else is in it', async () => {
    const el = await card('signed-in')
    expect(button(el, 'manage')).to.equal(null)
    expect(button(el, 'manage-data')).to.not.equal(null)
  })

  it('lets a Personal space choose the colour of its setlists, and take the choice back', async () => {
    const el = await card('signed-in')
    const events: SpaceColourEvent[] = []
    el.addEventListener(SpaceColourEvent.type, event => events.push(event as SpaceColourEvent))
    const input = must(el.shadowRoot?.querySelector<HTMLInputElement>('input[type=color]'))
    input.value = '#112233'
    input.dispatchEvent(new Event('change', { bubbles: true }))
    expect(events[0]?.colour).to.equal('#112233')
    expect(el.shadowRoot?.querySelector('.use-default')).to.equal(null)
    el.space = { ...space, colour: '#112233' }
    await el.updateComplete
    must(el.shadowRoot?.querySelector<HTMLButtonElement>('.use-default')).click()
    expect(events[1]?.colour).to.equal(null)
  })

  const order = (el: SpaceCard) =>
    Array.from(el.shadowRoot?.querySelectorAll('.actions button') ?? []).map(each => each.id)

  it('has no Switch button: the space tabs switch', async () => {
    const el = await card('signed-in')
    expect(order(el)).to.deep.equal(['sync', 'manage-data'])
  })

  it('says a Team is a Team, and what the person is in it', async () => {
    const team = await make(`Team ${crypto.randomUUID().slice(0, 8)}`, {
      team: { id: 't-1', role: 'writer' },
    })
    const el = await card('signed-in', { space: team })
    expect(el.shadowRoot?.querySelector('.title')?.textContent).to.equal(team.name)
    expect(labels(el)).to.deep.equal(['Team', 'Worship leader'])
  })

  it('says one song and one setlist in the singular, and a changed space is counted again', async () => {
    const el = await card('signed-out')
    expect(text(el)).to.contain('1 song ·')
    const other = await make(`Other ${crypto.randomUUID().slice(0, 8)}`)
    el.space = other
    await waitUntil(() => el._summary, 'the other space to be counted')
    await el.updateComplete
    expect(el._summary).to.not.equal(null)
  })

  describe('the line about syncing', () => {
    it('says what stands in the way', async () => {
      expect(text(await card('signed-out'))).to.contain('Sign in to sync')
      // (a Personal space does not need Google Drive, connected or not: it syncs with Chordless)
      expect(text(await card('signed-in'))).to.contain('Not synced yet')
      expect(text(await card(null))).to.not.contain('sync')
    })

    it('offers no Sync until it can: for someone signed in, a space on Chordless or a Personal one', async () => {
      const moved = { ...space, server }
      for (const state of ['signed-out', null] as const) {
        expect(button(await card(state, { space: moved }), 'sync')).to.equal(null)
      }
      expect(button(await card('signed-in', { space: moved }), 'sync')).to.not.equal(null)
      expect(button(await card('signed-in'), 'sync')).to.not.equal(null)
    })

    it('lets a Team’s member sync with no Drive: the Team’s files come through Chordless', async () => {
      const team = await make(`Team ${crypto.randomUUID().slice(0, 8)}`, {
        team: { id: 't-2', role: 'reader', churchId: 'church-1' },
      })
      const el = await card('signed-in', { space: team })
      expect(button(el, 'sync')).to.not.equal(null)
      expect(text(el)).to.contain('Not synced yet')
    })

    it('says when it last synced, or that it has not', async () => {
      expect(text(await card('signed-in'))).to.contain('Not synced yet')
      recordSync(space.id)
      expect(text(await card('signed-in'))).to.contain('Synced Just now')
    })
  })

  describe('syncing', () => {
    let moved: Space
    beforeEach(() => {
      moved = { ...space, server }
    })

    /** A card for a space on Chordless, whose sync is `syncSpace` */
    async function movedCard(syncSpace: SpaceCard['syncSpace']) {
      const el = await card('signed-in', { space: moved })
      el.syncSpace = syncSpace
      return el
    }

    it('syncs that space, says when, and tells the page', async () => {
      const synced: string[] = []
      const el = await movedCard(async given => {
        synced.push(given.id)
        return recordSync(given.id)
      })
      let told = 0
      el.addEventListener(SpaceSyncedEvent.type, () => told++)
      must(button(el, 'sync')).click()
      await waitUntil(() => text(el).includes('Synced Just now'), undefined, { timeout: 3000 })
      expect(synced).to.deep.equal([space.id])
      expect(told).to.equal(1)
    })

    it('says what went wrong, and can be tried again', async () => {
      const el = await movedCard(async () => {
        throw new Error('offline')
      })
      must(button(el, 'sync')).click()
      await waitUntil(() => text(el).includes('Sync failed'), undefined, { timeout: 3000 })
      expect(text(el)).to.contain('Sync failed')
      expect(must(button(el, 'sync')).disabled).to.equal(false)
    })

    it('does not start a second sync while one is going', async () => {
      const el = await card('signed-in')
      el._syncing = true
      await el._sync()
      expect(el._progress).to.equal('')
    })

    it('says it is syncing while it does', async () => {
      let finish = () => {}
      const el = await movedCard(
        () =>
          new Promise<string>(resolve => {
            finish = () => resolve(recordSync(space.id))
          })
      )
      must(button(el, 'sync')).click()
      await el.updateComplete
      expect(text(el)).to.contain('Starting…')
      finish()
      await waitUntil(() => !el._syncing, undefined, { timeout: 3000 })
    })
  })

  describe('moving to Chordless', () => {
    it('has no Move button: a Personal space moves by itself at its first sync, and the Sync button is there for it', async () => {
      const el = await card('signed-in')
      expect(button(el, 'move-to-server')).to.equal(null)
      expect(button(el, 'sync')).to.not.equal(null)
      for (const state of ['signed-out', null] as const)
        expect(button(await card(state), 'sync')).to.equal(null)
    })

    describe('a space that has moved', () => {
      let moved: Space
      beforeEach(async () => {
        moved = await make(`Moved ${crypto.randomUUID().slice(0, 8)}`, {
          server,
        })
      })

      it('does not say it is stored on Chordless, and offers nothing of Google Drive', async () => {
        const el = await card('signed-in', { space: moved })
        expect(text(el)).not.to.contain('Stored on Chordless')
        expect(text(el)).not.to.contain('Google Drive:')
        expect(button(el, 'disconnect-drive')).to.equal(null)
        expect(button(el, 'connect-drive')).to.equal(null)
        expect(button(el, 'reconnect-drive')).to.equal(null)
        expect(text(el)).not.to.contain('Its old files')
      })

      it('syncs with a Chordless sign-in alone, whatever its Drive, and says nothing of Drive', async () => {
        const el = await card('signed-in', { space: moved })
        expect(button(el, 'sync')).to.not.equal(null)
        expect(text(el)).not.to.contain('Google Drive is not connected')
        expect(text(el)).not.to.contain('Google Drive needs reconnecting')
      })
    })
  })
})
