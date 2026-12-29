import { expect, fixture, html } from '@open-wc/testing'
import type { SongHistory } from '../src/components/song-history.ts'
import { waitUntil } from './test-helpers.ts'
import '../src/components/song-history.ts'
import { SongVersionsChangedEvent } from '../src/components/song-versions.ts'
import { ChordlessDB } from '../src/js/db.ts'
import type { HistoryEntry } from '../src/js/library/library-history.ts'
import { createSpace, deleteSpace, updateSpace } from '../src/js/spaces/space.ts'
import { t } from '../src/js/text.ts'
import { installFakeAuthWorker, sessionFor } from './fake-auth-worker.ts'
import { must } from './must.ts'
import { clearToasts, deleteDatabase, shownToast, suppressConsoleLogs } from './test-helpers.ts'

const { describe, it, beforeEach, afterEach } = window

suppressConsoleLogs()

const entry = (id: string, kind: string, over: Partial<HistoryEntry> = {}): HistoryEntry => ({
  id,
  kind,
  at: '2026-12-05T09:14:00.000Z',
  version: 1,
  batch: null,
  summary: {},
  changedChart: false,
  contentHash: 'h1',
  actor: { name: 'Sam', me: false },
  ...over,
})

describe('song-history', () => {
  let spaceId: string
  let db: ChordlessDB
  let uninstall: () => void
  const original = window.fetch
  /** What the Worker is asked, and what it says: the history of the song, and the answer to each restore */
  const calls: { path: string; method: string; body: unknown }[] = []
  let history: object
  let restoreStatus = 200
  let listFails = false
  let chartFails = false

  const newest = [
    entry('E4', 'edit', {
      changedChart: true,
      contentHash: 'h3',
      version: 3,
      summary: { fields: ['chart'] },
    }),
    entry('E3', 'rename', {
      contentHash: 'h2',
      version: 2,
      actor: { name: null, me: true },
      summary: { title: { from: 'Amazing grace', to: 'Amazing Grace' } },
    }),
    entry('E2', 'import', { changedChart: true, contentHash: 'h2', actor: null }),
    entry('E1', 'baseline', { changedChart: true, contentHash: 'h1', actor: null }),
  ]
  const song = (over: object = {}) => ({
    version: 3,
    contentHash: 'h3',
    key: 'G',
    ...over,
  })

  beforeEach(async () => {
    const auth = installFakeAuthWorker()
    uninstall = auth.uninstall
    auth.worker.stored = {
      blob: '',
      metadata: { session: sessionFor('access') },
      updated_at: new Date().toISOString(),
    }
    calls.length = 0
    restoreStatus = 200
    listFails = false
    chartFails = false
    history = { entries: newest, mayRestore: true, song: song() }
    window.fetch = async (input, init) => {
      const path = new URL(String(input)).pathname
      const method = init?.method ?? 'GET'
      calls.push({ path, method, body: init?.body ? JSON.parse(String(init.body)) : null })
      const json = (data: unknown, status = 200) =>
        new Response(JSON.stringify(data), {
          status,
          headers: { 'Content-Type': 'application/json' },
        })
      if (path.endsWith('/history')) return listFails ? json({ error: 'down' }, 503) : json(history)
      if (path.endsWith('/restore'))
        return json(
          restoreStatus === 200 ? { song: { version: 4 } } : { error: 'x' },
          restoreStatus
        )
      if (method === 'PATCH') return json({ song: {} })
      if (chartFails) return json({ error: 'gone' }, 503)
      return json({
        id: path.split('/').pop(),
        chordpro: path.endsWith('E4') ? 'current' : 'previous',
      })
    }
    const space = await createSpace(`History ${crypto.randomUUID().slice(0, 8)}`)
    spaceId = space.id
    await updateSpace(spaceId, {
      server: { libraryId: 'lib1', movedAt: '2026-12-01T00:00:00.000Z' },
    })
    db = new ChordlessDB(spaceId)
    await db.init()
  })

  afterEach(async () => {
    clearToasts()
    window.fetch = original
    uninstall()
    must(db.db).close()
    await deleteDatabase(spaceId)
    await deleteSpace(spaceId)
  })

  const show = async (pull: (spaceId: string) => Promise<void> = async () => undefined) => {
    const el = await fixture<SongHistory>(
      html`<song-history .uuid=${'s1'} .db=${db} .pull=${pull}></song-history>`
    )
    await waitUntil(
      // (that it is loading is a note too, which is not what is waited for)
      () =>
        el.shadowRoot?.querySelector('li') ||
        all(el, '.note').some(note => note.textContent !== t('history-loading')),
      'history'
    )
    await el.updateComplete
    return el
  }
  const $ = (el: SongHistory, selector: string) => el.shadowRoot?.querySelector(selector) ?? null
  const all = (el: SongHistory, selector: string) => [
    ...(el.shadowRoot?.querySelectorAll(selector) ?? []),
  ]
  const click = async (el: SongHistory, selector: string) => {
    ;($(el, selector) as HTMLElement).click()
    await el.updateComplete
  }
  const words = (el: SongHistory) => all(el, '.what').map(each => each.textContent?.trim())

  it('says who did what, newest first, as the person is named, and offers Compare only for an earlier chart', async () => {
    const el = await show()
    expect(words(el)).to.deep.equal([
      'Sam edited it',
      'You renamed it',
      'A former member added it',
      'Starting point',
    ])
    expect($(el, '.detail')?.textContent).to.contain('“Amazing grace” became “Amazing Grace”')
    // (not at the entry the song is at now, nor at a rename, which did not change the chart: the import and the starting point)
    expect(all(el, '.compare').length).to.equal(2)
    expect(calls[0]).to.deep.include({
      path: '/api/libraries/lib1/songs/s1/history',
      method: 'GET',
    })
  })

  it('shows nothing for a library kept on this device alone', async () => {
    await updateSpace(spaceId, { server: undefined })
    const el = await fixture<SongHistory>(
      html`<song-history .uuid=${'s1'} .db=${db}></song-history>`
    )
    await new Promise(resolve => setTimeout(resolve, 50))
    expect(el.shadowRoot?.querySelector('section')).to.equal(null)
    expect(calls.length).to.equal(0)
  })

  it('says so when the history cannot be had, or the device is offline', async () => {
    listFails = true
    expect($(await show(), '.note')?.textContent).to.contain("Couldn't load the history")
    const online = Object.getOwnPropertyDescriptor(Navigator.prototype, 'onLine')
    Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => false })
    try {
      const el = await fixture<SongHistory>(
        html`<song-history .uuid=${'s1'} .db=${db}></song-history>`
      )
      await waitUntil(() => el.shadowRoot?.querySelector('.note'), 'offline')
      expect($(el, '.note')?.textContent).to.contain('needs a connection')
    } finally {
      delete (navigator as { onLine?: boolean }).onLine
      if (online) Object.defineProperty(Navigator.prototype, 'onLine', online)
    }
  })

  it('compares an earlier chart with the current one, and closes the comparison', async () => {
    const el = await show()
    await click(el, '.compare')
    await waitUntil(() => $(el, 'chart-diff'), 'the comparison')
    const diff = $(el, 'chart-diff') as unknown as {
      charts: string[]
      labels: { heading: string }[]
    }
    expect(diff.charts).to.deep.equal(['current', 'previous'])
    expect(diff.labels.map(each => each.heading)).to.deep.equal([
      'Current version',
      'Previous version',
    ])
    await click(el, '.close')
    expect($(el, 'chart-diff')).to.equal(null)
  })

  it('tells of a chart that cannot be fetched, and goes on', async () => {
    const el = await show()
    chartFails = true
    await click(el, '.compare')
    await waitUntil(() => shownToast(), 'the toast')
    expect(shownToast()?.message).to.equal("Couldn't load the history.")
    expect($(el, 'chart-diff')).to.equal(null)
  })

  it('does not offer Restore to a member who may not', async () => {
    history = { entries: newest, mayRestore: false, song: song() }
    const el = await show()
    await click(el, '.compare')
    await waitUntil(() => $(el, 'chart-diff'), 'the comparison')
    expect($(el, '.restore')).to.equal(null)
  })

  it('restores asked once, tells the song page, and offers Undo, which restores what the song was', async () => {
    const el = await show()
    let changed = 0
    const pulled: string[] = []
    el.pull = async id => {
      pulled.push(id)
    }
    el.addEventListener(SongVersionsChangedEvent.type, () => changed++)
    await click(el, '.compare')
    await waitUntil(() => $(el, '.restore'), 'Restore')
    await click(el, '.restore')
    expect($(el, '.confirm')?.textContent).to.contain('The current version stays in the history')
    await click(el, '.confirm-restore')
    await waitUntil(() => shownToast()?.message === 'Restored.', 'the toast')
    expect(calls.find(call => call.method === 'POST')).to.deep.include({
      path: '/api/libraries/lib1/songs/s1/history/E2/restore',
      body: { baseVersion: 3 },
    })
    expect(pulled).to.deep.equal([spaceId])
    expect(changed).to.equal(1)
    // (the toast's Undo puts back the entry the song was at)
    shownToast()?.action?.run()
    await waitUntil(() => calls.filter(call => call.method === 'POST').length === 2, 'the undo')
    expect(calls.filter(call => call.method === 'POST')[1]).to.deep.include({
      path: '/api/libraries/lib1/songs/s1/history/E4/restore',
    })
  })

  it('keeps the current chart as a variant, named, when asked', async () => {
    const el = await show()
    await click(el, '.compare')
    await waitUntil(() => $(el, '.restore'), 'Restore')
    await click(el, '.restore')
    const keep = $(el, 'input[name=keep]') as HTMLInputElement
    keep.checked = true
    keep.dispatchEvent(new Event('change'))
    await el.updateComplete
    const name = $(el, 'input[name=label]') as HTMLInputElement
    expect(name.value).to.match(/^Edited by Sam, /)
    name.value = 'Before the fix'
    await click(el, '.confirm-restore')
    await waitUntil(() => calls.some(call => call.method === 'POST'), 'the restore')
    expect(calls.find(call => call.method === 'POST')?.body).to.deep.equal({
      baseVersion: 3,
      keepAsVariant: { label: 'Before the fix' },
    })
  })

  it('says when the song changed elsewhere, or the restore failed, and looks again', async () => {
    const el = await show()
    await click(el, '.compare')
    await waitUntil(() => $(el, '.restore'), 'Restore')
    await click(el, '.restore')
    restoreStatus = 409
    await click(el, '.confirm-restore')
    await waitUntil(() => shownToast()?.kind === 'error', 'the toast')
    expect(shownToast()?.message).to.contain('changed elsewhere')
    clearToasts()
    await waitUntil(() => $(el, '.compare'), 'the list again')
    await click(el, '.compare')
    await waitUntil(() => $(el, '.restore'), 'Restore')
    await click(el, '.restore')
    restoreStatus = 500
    await click(el, '.confirm-restore')
    await waitUntil(() => shownToast()?.kind === 'error', 'the toast')
    expect(shownToast()?.message).to.equal("Couldn't restore that version.")
    // (and cancelling puts the buttons back)
    await click(el, '.confirm button[type=button]')
    expect($(el, '.restore')).to.not.equal(null)
  })

  it('takes the list away as soon as it looks again, so that nothing of the old one can be pressed', async () => {
    const el = await show()
    const listed = () => $(el, '.compare') !== null
    expect(listed()).to.equal(true)
    const looking = el._load()
    await el.updateComplete
    expect(listed()).to.equal(false)
    await looking
    await el.updateComplete
    expect(listed()).to.equal(true)
  })

  it('brings a deleted song back, for an admin, from its newest entry', async () => {
    history = {
      entries: [entry('E5', 'delete', { version: 4 }), ...newest],
      mayRestore: true,
      song: song({ version: 4, deletedAt: '2026-12-06T00:00:00.000Z' }),
    }
    const el = await show()
    await click(el, '.restore-song')
    await waitUntil(() => calls.some(call => call.method === 'PATCH'), 'the restore')
    expect(calls.find(call => call.method === 'PATCH')).to.deep.include({
      path: '/api/libraries/lib1/songs/s1',
      body: { deleted: false, baseVersion: 4 },
    })
  })

  it('uses a church team’s library path', async () => {
    await updateSpace(spaceId, {
      server: undefined,
      team: { id: 't1', role: 'admin', churchId: 'c1' },
    })
    await show()
    expect(calls[0].path).to.equal('/api/teams/t1/library/songs/s1/history')
  })

  it('names a person with no name, an entry of a kind it does not know, and an empty history', async () => {
    history = {
      entries: [entry('E9', 'mystery', { actor: { name: null, me: false } })],
      mayRestore: false,
      song: song(),
    }
    const el = await show()
    expect(words(el)).to.deep.equal(['mystery'])
    history = { entries: [], mayRestore: false, song: song() }
    expect($(await show(), '.note')?.textContent).to.contain('Nothing has changed yet')
    history = {
      entries: [entry('E8', 'edit', { actor: { name: null, me: false } })],
      mayRestore: false,
      song: song(),
    }
    expect(words(await show())).to.deep.equal(['A member edited it'])
  })

  it('compares nothing when no entry is the song’s own chart', async () => {
    history = { entries: newest, mayRestore: true, song: song({ contentHash: 'nothing-like-it' }) }
    const el = await show()
    const before = calls.length
    await click(el, '.compare')
    expect(calls.length).to.equal(before)
    expect($(el, '.comparison')).to.equal(null)
  })

  it('tells when Undo fails, and when a deleted song cannot be brought back', async () => {
    const el = await show()
    await click(el, '.compare')
    await waitUntil(() => $(el, '.restore'), 'Restore')
    await click(el, '.restore')
    await click(el, '.confirm-restore')
    await waitUntil(() => shownToast()?.message === 'Restored.', 'the toast')
    const undo = shownToast()?.action
    restoreStatus = 500
    undo?.run()
    await waitUntil(() => shownToast()?.kind === 'error', 'the failure')
    expect(shownToast()?.message).to.equal("Couldn't restore that version.")
    clearToasts()
    history = {
      entries: [entry('E5', 'delete', { version: 4 }), ...newest],
      mayRestore: true,
      song: song({ version: 4, deletedAt: '2026-12-06T00:00:00.000Z' }),
    }
    const deleted = await show()
    window.fetch = async () => new Response(JSON.stringify({ error: 'no' }), { status: 500 })
    await click(deleted, '.restore-song')
    await waitUntil(() => shownToast()?.kind === 'error', 'the failure')
  })
})
