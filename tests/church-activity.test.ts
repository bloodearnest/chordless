import { expect, fixture, html } from '@open-wc/testing'
import type { ChurchActivity } from '../src/components/church-activity.ts'
import '../src/components/church-activity.ts'
import type { ChurchActivityDigest } from '../src/components/church-activity-digest.ts'
import '../src/components/church-activity-digest.ts'
import '../src/components/church-activity-link.ts'
import type { ChurchActivityLink } from '../src/components/church-activity-link.ts'
import type { SongInfoDialog } from '../src/components/song-info-dialog.ts'
import type { ActivityItem } from '../src/js/spaces/church-activity.ts'
import { createSpace, deleteSpace, updateSpace } from '../src/js/spaces/space.ts'
import { installFakeAuthWorker, sessionFor } from './fake-auth-worker.ts'
import { clearToasts, shownToast, suppressConsoleLogs, waitUntil } from './test-helpers.ts'

const { describe, it, beforeEach, afterEach } = window

suppressConsoleLogs()

const item = (id: string, kind: string, over: Partial<ActivityItem> = {}): ActivityItem => ({
  id,
  kind,
  at: '2026-12-05T09:14:00.000Z',
  summary: {},
  batch: null,
  count: 1,
  song: { uuid: `u-${id}`, songId: `ccli-${id}`, title: `Song ${id}`, deleted: false },
  actor: { name: 'Sam', me: false },
  subject: null,
  ...over,
})

describe('church-activity', () => {
  let uninstall: () => void
  const original = window.fetch
  const calls: { path: string; query: URLSearchParams }[] = []
  let items: ActivityItem[]
  let more = false
  let failing = false
  let seenFails = false
  let digest = false
  /** The requests that wait to be let go, by what their address has in it: each is answered as things were when it was made */
  let held: { match: string; until: Promise<void> }[]
  const hold = (match: string) => {
    let release = () => {}
    const until = new Promise<void>(resolve => {
      release = resolve
    })
    held.push({ match, until })
    return async (el: ChurchActivity) => {
      release()
      await new Promise(resolve => setTimeout(resolve, 50))
      await el.updateComplete
    }
  }
  /** Church `slow` answers once this is resolved: 9 new, and the daily email on */
  let slow: Promise<void>
  let answerSlow: () => void
  /** Give what asked the slow church its answer, after what is shown is another church's */
  const answerLate = async (el: { updateComplete: Promise<unknown> }) => {
    answerSlow()
    await new Promise(resolve => setTimeout(resolve, 50))
    await el.updateComplete
  }
  let digestFails = false
  let newCount = 0
  /** How far the person had read, as the Worker says; and what the page told it they had read */
  let seen: string | null = null
  const marked: string[] = []

  beforeEach(() => {
    const auth = installFakeAuthWorker()
    uninstall = auth.uninstall
    auth.worker.stored = {
      blob: '',
      metadata: { session: sessionFor('access') },
      updated_at: new Date().toISOString(),
    }
    calls.length = 0
    failing = false
    seenFails = false
    digest = false
    held = []
    slow = new Promise(resolve => {
      answerSlow = resolve
    })
    digestFails = false
    more = false
    newCount = 0
    seen = null
    marked.length = 0
    items = [
      item('E5', 'delete', { actor: { name: null, me: true } }),
      item('E4', 'rename', { summary: { title: { from: 'Amazing grace', to: 'Amazing Grace' } } }),
      item('E3', 'import', { batch: 'B1', count: 3, actor: null }),
      item('E2', 'edit', { song: { uuid: 'u', songId: null, title: null, deleted: false } }),
      item('E1', 'mystery', { song: null }),
      item('E0', 'edit', {
        song: { uuid: 'z', songId: 'ccli-z', title: null, deleted: false },
        actor: { name: null, me: false },
      }),
    ]
    window.fetch = async (input, init) => {
      const url = new URL(String(input))
      calls.push({ path: url.pathname, query: url.searchParams })
      const now = { failing, items, more }
      const waits = held.find(({ match }) => url.href.includes(match))
      if (waits) {
        await waits.until
        if (now.failing) return new Response('{"error":"down"}', { status: 503 })
        if (url.pathname.endsWith('/activity'))
          return new Response(JSON.stringify({ items: now.items, more: now.more, seen }), {
            headers: { 'Content-Type': 'application/json' },
          })
      }
      if (url.pathname.endsWith('/seen')) {
        marked.push((JSON.parse(String(init?.body)) as { entry: string }).entry)
        return new Response(JSON.stringify({ seen: marked.at(-1) }), {
          status: seenFails ? 503 : 200,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      const json = (data: unknown, status = 200) =>
        new Response(JSON.stringify(data), {
          status,
          headers: { 'Content-Type': 'application/json' },
        })
      if (failing) return json({ error: 'down' }, 503)
      if (url.pathname.endsWith('/members'))
        return json([
          { id: 'p1', name: 'Sam', role: 'writer', joinedAt: 'x' },
          { id: 'p2', name: null, email: 'ann@example.com', role: 'reader', joinedAt: 'x' },
          { id: 'p3', name: null, role: 'reader', joinedAt: 'x' },
        ])
      if (url.pathname.startsWith('/api/v2/churches/slow/')) {
        await slow
        return json(url.pathname.endsWith('/new') ? { count: 9 } : { enabled: true })
      }
      if (url.pathname.endsWith('/digest')) {
        if (init?.method === 'PUT') {
          if (digestFails) return json({ error: 'down' }, 503)
          digest = (JSON.parse(String(init.body)) as { enabled: boolean }).enabled
        }
        return json({ enabled: digest, mayEnable: true })
      }
      if (url.pathname.endsWith('/new')) return json({ count: newCount })
      if (url.pathname.includes('/batch/'))
        return json({
          songs: [
            { uuid: 'a', songId: 'ccli-a', title: 'Oceans' },
            { uuid: 'b', songId: null, title: null },
          ],
        })
      return json({ items, more, seen })
    }
  })

  afterEach(() => {
    clearToasts()
    window.fetch = original
    uninstall()
  })

  const show = async () => {
    const el = await fixture<ChurchActivity>(
      html`<church-activity .churchId=${'c1'}></church-activity>`
    )
    await waitUntil(() => el._phase !== 'loading', 'the feed')
    await el.updateComplete
    return el
  }
  const $ = (el: Element, selector: string) => el.shadowRoot?.querySelector(selector) ?? null
  const all = (el: Element, selector: string) => [
    ...(el.shadowRoot?.querySelectorAll(selector) ?? []),
  ]
  const words = (el: ChurchActivity) =>
    all(el, 'ul > li > .what').map(each => each.textContent?.trim())
  const change = async (el: ChurchActivity, selector: string, value: string) => {
    const control = $(el, selector) as HTMLSelectElement | HTMLInputElement
    const before = calls.length
    control.value = value
    control.dispatchEvent(new Event('change'))
    await waitUntil(() => calls.length > before, 'the request')
    await waitUntil(() => el._phase !== 'loading', 'the feed')
    await el.updateComplete
  }

  it('says who did what to which song, newest first, as the person is named', async () => {
    const el = await show()
    expect(words(el)).to.deep.equal([
      'You deleted Song E5',
      'Sam renamed Song E4',
      'A former member added 3 songs',
      'Sam edited a song that is no longer here',
      'mystery',
      'A member edited a song that is no longer here',
    ])
    expect($(el, '.detail')?.textContent).to.equal('“Amazing grace” → “Amazing Grace”')
    const first = calls.find(call => call.path.endsWith('/activity'))
    expect(first?.path).to.equal('/api/v2/churches/c1/activity')
    expect(first?.query.has('kinds')).to.equal(false)
  })

  it('says what happened to the church’s people, by name, and who an invitation was for only where it is known', async () => {
    items = [
      item('P5', 'left', {
        song: null,
        actor: { name: 'Jo', me: false },
        subject: { name: 'Jo', me: false },
      }),
      item('P4', 'removed', {
        song: null,
        summary: { role: 'reader' },
        subject: { name: null, me: false },
      }),
      item('P3', 'removed', { song: null, subject: null }),
      item('P2', 'joined', {
        song: null,
        summary: { role: 'writer' },
        actor: { name: 'Jo', me: false },
        subject: { name: 'Jo', me: false },
      }),
      item('P1', 'invited', { song: null, summary: { role: 'admin', email: 'jo@example.com' } }),
      item('P0', 'invited', { song: null, summary: { role: 'mystery' }, subject: null }),
      item('PY', 'removed', {
        song: null,
        subject: { name: 'Sam', me: true },
        actor: { name: 'Alex', me: false },
      }),
    ]
    const el = await show()
    expect(words(el)).to.deep.equal([
      'Jo left the church',
      'Sam removed a member',
      'Sam removed a former member',
      'Jo joined as a worship leader',
      'Sam invited jo@example.com as an admin',
      'Sam invited someone as a member',
      'Alex removed you',
    ])
    // (nothing of a song, so nothing to open)
    expect(all(el, '.song').length).to.equal(0)
    await change(el, 'select[name=kind]', 'people')
    expect(calls.at(-1)?.query.get('kinds')).to.equal('invited,joined,removed,left')
  })

  it('marks what the person had not read, with the count, and marks it read for every device', async () => {
    seen = 'E3'
    const el = await show()
    // (E5 is the person’s own, and does not count)
    expect($(el, '.since')?.textContent).to.contain('1 new since you last looked')
    expect(all(el, 'li.new').length).to.equal(1)
    await waitUntil(() => marked.length === 1, 'the marker')
    expect(marked).to.deep.equal(['E5'])
    expect(calls.some(call => call.path.endsWith('/seen'))).to.equal(true)
    // (a person who has read none of it has all of it new, but their own)
    seen = null
    const first = await show()
    expect($(first, '.since')?.textContent).to.contain('5 new since you last looked')
    // (and one who has read it all has no line)
    seen = 'E5'
    expect($(await show(), '.since')).to.equal(null)
  })

  it('goes on when the marker cannot be written', async () => {
    seenFails = true
    const el = await show()
    await waitUntil(() => marked.length === 1, 'the marker')
    expect(words(el).length).to.equal(6)
  })

  it('filters by what changed, by who and by song, and says when nothing matches', async () => {
    const el = await show()
    await change(el, 'select[name=kind]', 'deletions')
    expect(calls.at(-1)?.query.get('kinds')).to.equal('delete,restore')
    await waitUntil(() => all(el, 'select[name=person] option').length > 1, 'the people')
    await change(el, 'select[name=person]', 'p1')
    expect(calls.at(-1)?.query.get('person')).to.equal('p1')
    expect(
      all(el, 'select[name=person] option').map(each => each.textContent?.trim())
    ).to.deep.equal(['Everyone', 'Sam', 'ann@example.com', 'A member'])
    await change(el, 'input[name=song]', ' grace ')
    expect(calls.at(-1)?.query.get('song')).to.equal('grace')
    items = []
    await change(el, 'input[name=song]', 'nothing')
    await waitUntil(() => $(el, '.note'), 'the note')
    expect($(el, '.note')?.textContent).to.contain('Nothing matches')
    // (filtered, it does not mark anything read)
    marked.length = 0
    items = [item('E9', 'edit')]
    await change(el, 'input[name=song]', 'x')
    expect(marked.length).to.equal(0)
  })

  it('says so when the library has had no changes', async () => {
    items = []
    expect($(await show(), '.note')?.textContent).to.contain(
      'Nothing has changed in the library yet'
    )
  })

  it('opens an import to list its songs, and closes it', async () => {
    const el = await show()
    ;($(el, '.open-batch') as HTMLElement).click()
    await waitUntil(() => $(el, '.batch'), 'the songs')
    expect(all(el, '.batch .song').map(each => each.textContent?.trim())).to.deep.equal([
      'Oceans',
      'a song that is no longer here',
    ])
    expect(calls.at(-1)?.path).to.equal('/api/v2/churches/c1/activity/batch/B1')
    ;($(el, '.open-batch') as HTMLElement).click()
    await el.updateComplete
    expect($(el, '.batch')).to.equal(null)
  })

  it('loads older items below the newest, and says when that fails', async () => {
    more = true
    const el = await show()
    items = [item('E0', 'edit')]
    more = false
    ;($(el, '.more') as HTMLElement).click()
    await waitUntil(() => words(el).length === 7, 'older')
    expect(calls.at(-1)?.query.get('before')).to.equal('E0')
    expect($(el, '.more')).to.equal(null)
    more = true
    items = [item('Ex', 'edit')]
    const again = await show()
    failing = true
    ;($(again, '.more') as HTMLElement).click()
    await waitUntil(() => shownToast(), 'the toast')
    expect(shownToast()?.kind).to.equal('error')
  })

  describe('what is answered late', () => {
    const choose = (el: ChurchActivity, value: string) => {
      const kind = $(el, 'select[name=kind]') as HTMLSelectElement
      kind.value = value
      kind.dispatchEvent(new Event('change'))
    }
    const settled = async (el: ChurchActivity) => {
      await waitUntil(() => el._phase === 'ready', 'the feed')
      await el.updateComplete
    }

    it('for the filters before is not shown, nor that it failed', async () => {
      for (const fails of [false, true]) {
        const el = await show()
        const release = hold('kinds=delete')
        failing = fails
        items = [item('D1', 'delete')]
        choose(el, 'deletions')
        await waitUntil(() => calls.at(-1)?.query.get('kinds') === 'delete,restore', 'the request')
        failing = false
        items = [item('P1', 'joined', { song: null, summary: { role: 'reader' } })]
        choose(el, 'people')
        await settled(el)
        const shown = words(el)
        await release(el)
        expect(words(el)).to.deep.equal(shown)
        expect(el._phase).to.equal('ready')
        held = []
      }
    })

    it('as older items of the filters before is not put under the ones there are', async () => {
      for (const fails of [false, true]) {
        more = true
        items = [item('E1', 'edit')]
        const el = await show()
        const release = hold('before=')
        failing = fails
        ;($(el, '.more') as HTMLElement).click()
        await waitUntil(() => calls.at(-1)?.query.has('before'), 'the request')
        failing = false
        items = [item('D1', 'delete')]
        choose(el, 'deletions')
        await settled(el)
        // (and there are older ones of these to ask for)
        expect(($(el, '.more') as HTMLButtonElement).disabled).to.equal(false)
        await release(el)
        expect(words(el)).to.deep.equal(['Sam deleted Song D1'])
        expect(Boolean(shownToast())).to.equal(false)
        held = []
      }
    })

    it('as the songs of an import is not listed under another that was opened since', async () => {
      for (const fails of [false, true]) {
        items = [
          item('I2', 'import', { batch: 'B2', count: 2 }),
          item('I1', 'import', { batch: 'B1', count: 2 }),
        ]
        const el = await show()
        const release = hold('/batch/B2')
        const other = hold('/batch/B1')
        failing = fails
        const [second, first] = all(el, '.open-batch') as HTMLElement[]
        second.click()
        await waitUntil(() => calls.at(-1)?.path.endsWith('/B2'), 'the request')
        failing = false
        first.click()
        await release(el)
        expect(all(el, '.batch').length).to.equal(0)
        expect(Boolean(shownToast())).to.equal(false)
        await other(el)
        expect(all(el, '.batch').length).to.equal(1)
        held = []
      }
    })

    it('as the people of another church is not what there is to filter by', async () => {
      const release = hold('/churches/other/members')
      const el = await fixture<ChurchActivity>(
        html`<church-activity .churchId=${'other'}></church-activity>`
      )
      el.churchId = 'c1'
      await waitUntil(() => el._people.length > 0, 'the people')
      const people = el._people
      await release(el)
      expect(el._people === people).to.equal(true)
    })
  })

  it('says when it cannot be had, or the device is offline', async () => {
    failing = true
    expect($(await show(), '.note')?.textContent).to.contain("Couldn't load the activity")
    failing = false
    const online = Object.getOwnPropertyDescriptor(Navigator.prototype, 'onLine')
    Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => false })
    try {
      expect($(await show(), '.note')?.textContent).to.contain('needs a connection')
    } finally {
      delete (navigator as { onLine?: boolean }).onLine
      if (online) Object.defineProperty(Navigator.prototype, 'onLine', online)
    }
  })

  it('tells of an import whose songs cannot be listed, and opens a song’s info from the church’s own copy', async () => {
    const space = await createSpace(`Church ${crypto.randomUUID().slice(0, 8)}`)
    await updateSpace(space.id, { team: { id: 't1', role: 'admin', churchId: 'c1' } })
    try {
      const el = await show()
      ;($(el, '.song') as HTMLElement).click()
      const dialog = $(el, 'song-info-dialog') as SongInfoDialog
      await waitUntil(() => dialog.db, 'the dialog')
      expect(dialog._shown).to.deep.equal(['ccli-E5', 'Song E5', ''])
      failing = true
      ;($(el, '.open-batch') as HTMLElement).click()
      await waitUntil(() => shownToast(), 'the toast')
      expect(shownToast()?.kind).to.equal('error')
    } finally {
      await deleteSpace(space.id)
    }
  })

  it('opens a song of a device with no copy of the church, and none with no song id', async () => {
    const el = await show()
    ;($(el, '.song') as HTMLElement).click()
    const dialog = $(el, 'song-info-dialog') as SongInfoDialog
    await waitUntil(() => dialog._shown, 'the dialog')
    expect(dialog.db).to.equal(null)
    expect(all(el, '.song').length).to.equal(3)
    // (a song that is gone from the church has a name to open by, and a song with no id opens nothing)
    ;(all(el, '.song')[2] as HTMLElement).click()
    await waitUntil(() => dialog._shown?.[0] === 'ccli-z', 'the song')
    expect(dialog._shown).to.deep.equal(['ccli-z', '', ''])
    ;($(el, '.open-batch') as HTMLElement).click()
    await waitUntil(() => $(el, '.batch'), 'the songs')
    const before = dialog._shown
    ;(all(el, '.batch .song')[1] as HTMLElement).click()
    await el.updateComplete
    expect(dialog._shown).to.equal(before)
  })

  describe('the link from the church page', () => {
    const link = async () => {
      const el = await fixture<ChurchActivityLink>(
        html`<church-activity-link .churchId=${'c1'}></church-activity-link>`
      )
      await new Promise(resolve => setTimeout(resolve, 50))
      await el.updateComplete
      return el
    }

    it('says how many are new since the person last looked', async () => {
      newCount = 4
      const el = await link()
      expect($(el, 'a')?.getAttribute('href')).to.equal('/account/church/c1/activity')
      expect($(el, '.new')?.textContent).to.equal('4 new since you last looked')
      expect(calls.at(-1)?.path).to.equal('/api/v2/churches/c1/activity/new')
    })

    it('is a link still, with no count, when there is none or it cannot be had', async () => {
      expect($(await link(), '.new')).to.equal(null)
      newCount = 3
      failing = true
      expect($(await link(), '.new')).to.equal(null)
      const none = await fixture<ChurchActivityLink>(
        html`<church-activity-link></church-activity-link>`
      )
      expect(none.shadowRoot?.querySelector('a')).to.equal(null)
    })

    it('has the count of the church that is shown, not of the one before that answered late', async () => {
      newCount = 4
      const el = await fixture<ChurchActivityLink>(
        html`<church-activity-link .churchId=${'slow'}></church-activity-link>`
      )
      el.churchId = 'c1'
      await waitUntil(() => $(el, '.new'), 'the count')
      await answerLate(el)
      expect($(el, '.new')?.textContent).to.contain('4 new')
    })

    it('has no count while the device is offline', async () => {
      newCount = 3
      const online = Object.getOwnPropertyDescriptor(Navigator.prototype, 'onLine')
      Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => false })
      try {
        expect($(await link(), '.new')).to.equal(null)
      } finally {
        delete (navigator as { onLine?: boolean }).onLine
        if (online) Object.defineProperty(Navigator.prototype, 'onLine', online)
      }
    })
  })

  describe('the daily email', () => {
    const toggle = async (admin = true) => {
      const el = await fixture<ChurchActivityDigest>(
        html`<church-activity-digest .churchId=${'c1'} ?admin=${admin}></church-activity-digest>`
      )
      await new Promise(resolve => setTimeout(resolve, 50))
      await el.updateComplete
      return el
    }
    const box = (el: Element) => $(el, 'input') as HTMLInputElement

    it('is an admin’s choice, off until they turn it on, and turned off again', async () => {
      const el = await toggle()
      expect(box(el).checked).to.equal(false)
      expect($(el, 'p')?.textContent).to.contain('never lyrics or charts')
      box(el).click()
      await waitUntil(() => digest, 'the choice')
      await el.updateComplete
      expect(box(el).checked).to.equal(true)
      expect(calls.at(-1)?.path).to.equal('/api/v2/churches/c1/activity/digest')
      box(el).click()
      await waitUntil(() => !digest, 'off again')
    })

    it('shows the choice made, and cannot be changed while the page is locked', async () => {
      digest = true
      const el = await toggle()
      expect(box(el).checked).to.equal(true)
      el.locked = true
      await el.updateComplete
      expect(box(el).disabled).to.equal(true)
    })

    it('shows nothing to anyone but an admin, or where it cannot be had', async () => {
      expect((await toggle(false)).shadowRoot?.querySelector('input')).to.equal(null)
      failing = true
      expect((await toggle()).shadowRoot?.querySelector('input')).to.equal(null)
    })

    it('shows the choice of the church that is shown, not of the one before that answered or was saved late', async () => {
      const el = await fixture<ChurchActivityDigest>(
        html`<church-activity-digest .churchId=${'slow'} admin></church-activity-digest>`
      )
      el.churchId = 'c1'
      await waitUntil(() => box(el), 'the choice')
      await answerLate(el)
      expect(box(el).checked).to.equal(false)

      slow = new Promise(resolve => {
        answerSlow = resolve
      })
      el._known = true
      el.churchId = 'slow'
      const saved = el._change({ target: { checked: true } } as unknown as Event)
      el.churchId = 'c1'
      await waitUntil(() => box(el), 'the choice again')
      await answerLate(el)
      await saved
      expect(box(el).checked).to.equal(false)
    })

    it('tells when the choice cannot be saved, and leaves it as it was', async () => {
      const el = await toggle()
      digestFails = true
      box(el).click()
      await waitUntil(() => shownToast(), 'the toast')
      expect(shownToast()?.message).to.equal("Couldn't change the daily email.")
      await el.updateComplete
      expect(box(el).checked).to.equal(false)
    })
  })
})
