/** A church on the Account page (church-card.ts): its teams, what is in it, Sync for every team, and Open */
import { expect, fixture, html, waitUntil } from '@open-wc/testing'
import type { ChurchCard } from '../src/components/church-card.ts'
import '../src/components/church-card.ts'
import { SpaceDefaultEvent, SpaceSyncedEvent } from '../src/components/space-card.ts'
import type { Space } from '../src/js/data-types.ts'
import { ChordlessDB } from '../src/js/db.ts'
import { forgetSync, recordSync } from '../src/js/last-sync.ts'
import { addChart } from '../src/js/song-utils.ts'
import { createSpace, deleteSpace, updateSpace } from '../src/js/space.ts'
import { makeSetlist } from './builders.ts'
import { must } from './must.ts'
import { suppressConsoleLogs } from './test-helpers.ts'

const { describe, it, afterEach } = window

suppressConsoleLogs()

describe('church-card', () => {
  const made: string[] = []
  afterEach(async () => {
    for (const id of made.splice(0)) {
      forgetSync(id)
      await deleteSpace(id).catch(() => {})
    }
  })

  /** A team of a church on this device, with some setlists (and the church's songs, in the first) */
  async function team(name: string, setlists: number, extra: Partial<Space['team']> = {}) {
    const created = await createSpace(`${name} ${crypto.randomUUID().slice(0, 8)}`)
    made.push(created.id)
    const db = new ChordlessDB(created.id)
    await db.init()
    await addChart(db, `{title: ${name}}\n{key: G}\n[G]${name} line`, {
      variantLabel: 'Original',
      importSource: 'test',
      makeDefault: 'first',
    })
    for (let n = 0; n < setlists; n++)
      await db.saveSetlist(makeSetlist({ id: `${created.id}-${n}`, date: '2026-12-06' }))
    db.db?.close()
    return updateSpace(created.id, {
      team: {
        id: `t-${created.id}`,
        role: 'writer',
        churchId: 'church-1',
        ...extra,
      } as Space['team'],
    })
  }

  async function card(
    spaces: Space[],
    signIn: string | null = 'signed-in',
    defaultId: string | null = null
  ) {
    const el = await fixture<ChurchCard>(
      html`<church-card .spaces=${spaces} .signIn=${signIn} .defaultId=${defaultId}></church-card>`
    )
    await waitUntil(() => el._summaries.size === spaces.length, 'the counts')
    await el.updateComplete
    return el
  }
  const text = (el: ChurchCard) => el.shadowRoot?.textContent?.replace(/\s+/g, ' ') ?? ''
  const button = (el: ChurchCard, id: string) =>
    el.shadowRoot?.querySelector<HTMLButtonElement>(`#${id}`) ?? null

  it('names the church and what the person is in it, lists its teams with their setlists, and opens its page', async () => {
    const one = await team('Sunday', 2, { churchName: 'Gateway' })
    const two = await team('Youth', 1, { churchName: 'Gateway' })
    const el = await card([one, two])
    expect(text(el)).to.contain('Gateway')
    expect(text(el)).to.contain('Worship leader')
    const teams = [...(el.shadowRoot?.querySelectorAll('.team') ?? [])].map(row =>
      row.textContent?.replace(/\s+/g, ' ').trim()
    )
    expect(teams[0]).to.contain('2 setlists')
    expect(teams[1]).to.contain('1 setlist')
    expect(text(el)).to.contain('1 song in its library')
    expect(el.shadowRoot?.querySelector('#open')?.getAttribute('href')).to.equal(
      '/account/church/church-1'
    )
  })

  it('is named for its first team until the device has heard the church’s name', async () => {
    const one = await team('Sunday', 0)
    const el = await card([one])
    expect(must(el.shadowRoot?.querySelector('.title')).textContent).to.equal(one.name)
  })

  it('marks the default team, and offers the others to be made so', async () => {
    const one = await team('Sunday', 0)
    const two = await team('Youth', 0)
    const el = await card([one, two], 'signed-in', two.id)
    const rows = [...(el.shadowRoot?.querySelectorAll<HTMLElement>('.team') ?? [])]
    expect(rows[1].querySelector('.default')).to.not.equal(null)
    expect(rows[1].querySelector('.make-default')).to.equal(null)
    const chosen: string[] = []
    el.addEventListener(SpaceDefaultEvent.type, event =>
      chosen.push((event as SpaceDefaultEvent).spaceId)
    )
    must(rows[0].querySelector<HTMLButtonElement>('.make-default')).click()
    expect(chosen).to.deep.equal([one.id])
  })

  it('offers nothing to choose with one team and no default', async () => {
    const one = await team('Sunday', 0)
    const el = await card([one])
    expect(el.shadowRoot?.querySelector('.make-default')).to.equal(null)
  })

  it('says what stands in the way of syncing, and offers Sync only when it can', async () => {
    const one = await team('Sunday', 0)
    for (const [state, said] of [
      ['signed-out', 'Sign in to sync'],
      ['expired', 'Sign-in expired'],
      ['signed-in', 'Not synced yet'],
      ['no-drive', 'Not synced yet'],
    ] as const) {
      const el = await card([one], state)
      expect(text(el)).to.contain(said)
      expect(button(el, 'sync') === null).to.equal(state === 'signed-out' || state === 'expired')
    }
    expect(text(await card([one], null))).to.not.contain('sync')
    recordSync(one.id)
    expect(text(await card([one]))).to.contain('Synced Just now')
  })

  it('syncs every team of the church, says when, and tells the page', async () => {
    const one = await team('Sunday', 0)
    const two = await team('Youth', 0)
    const el = await card([one, two])
    const synced: string[] = []
    el.syncSpace = async space => {
      synced.push(space.id)
      return recordSync(space.id)
    }
    let told = 0
    el.addEventListener(SpaceSyncedEvent.type, () => told++)
    must(button(el, 'sync')).click()
    await waitUntil(() => text(el).includes('Synced Just now'), 'the sync', { timeout: 3000 })
    expect(synced).to.deep.equal([one.id, two.id])
    expect(told).to.equal(1)
  })

  it('says what went wrong, and can be tried again; and does not start a second sync while one is going', async () => {
    const one = await team('Sunday', 0)
    const el = await card([one])
    el.syncSpace = async () => {
      throw new Error('offline')
    }
    must(button(el, 'sync')).click()
    await waitUntil(() => text(el).includes('Sync failed'), 'the failure', { timeout: 3000 })
    expect(button(el, 'sync')?.disabled).to.equal(false)
    el._syncing = true
    await el._sync()
    expect(el._error).to.contain('Sync failed')
  })
})
