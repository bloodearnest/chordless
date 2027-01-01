/**
 * Making a setlist from an email: the review of its songs, what the person decides, and the
 * setlist it makes or the one it updates. (The whole thing, in a browser with a setlist waiting on the
 * Worker, is in import-setlist.playwright.ts.)
 */

import { expect, fixture, html } from '@open-wc/testing'
import type { SetlistDetailsForm } from '../src/components/setlist-details-form.ts'
import {
  type SetlistEmailImport,
  SetlistEmailImportedEvent,
} from '../src/components/setlist-email-import.ts'
import { TeamError } from '../src/js/account/worker-call.ts'
import { setRouter } from '../src/js/app/navigation.ts'
import { matchRoute, type Route } from '../src/js/app/router.ts'
import { type ChordlessDB, openSpace } from '../src/js/db.ts'
import type { ImportedSetlist } from '../src/js/import/email-setlist.ts'
import { markedFromPdf } from '../src/js/import/pdf-chart.ts'
import type { SongFileToAdd } from '../src/js/import/song-imports.ts'
import type { WaitingSong } from '../src/js/import/waiting-song.ts'
import { addChart, createSong } from '../src/js/library/song-add.ts'
import { openDefaultSpace } from '../src/js/spaces/all-spaces.ts'
import { getDefaultSpaceId, setDefaultSpaceId } from '../src/js/spaces/default-space.ts'
import { NEW_PERSON } from '../src/js/spaces/leaders.ts'
import { LibraryRegistry } from '../src/js/spaces/libraries-db.ts'
import { forgetLibraries } from '../src/js/spaces/library-scope.ts'
import { personFor } from '../src/js/spaces/people.ts'
import { createSpace, deleteSpace, updateSpace } from '../src/js/spaces/space.ts'
import { makeEntry, makeImportedSong, makeSetlist } from './builders.ts'
import { addSong } from './device-harness.ts'
import { FakeAuthWorker, installFakeAuthWorker } from './fake-auth-worker.ts'
import { must } from './must.ts'
import {
  clearToasts,
  deleteDatabase,
  nothingFor,
  shownToast,
  suppressConsoleLogs,
  waitUntil,
} from './test-helpers.ts'
import '../src/components/setlist-email-import.ts'

const { describe, it, beforeEach, afterEach } = window

suppressConsoleLogs()

const KEPT = 'chordless:email-import'
const chart = (title: string, ccli = '', key = 'G') =>
  `{title: ${title}}\n{key: ${key}}\n${ccli ? `{ccli: ${ccli}}\n` : ''}\n[${key}]${title} words`

const email = (over: Partial<ImportedSetlist> = {}): ImportedSetlist => ({
  name: 'Sunday 25th October',
  date: '2099-10-25',
  dateWarning: null,
  sentDate: '2099-10-20',
  orderFromList: true,
  leader: { name: 'Leader One', email: 'one@example.com' },
  songs: [],
  unlisted: [],
  ...over,
})

describe('setlist-email-import', () => {
  let before: string | null
  let spaceId: string
  let db: ChordlessDB
  let importer: SetlistEmailImport
  let visited: string[]
  /** What the Worker holds for the account, by id, and what the page removed */
  let held: Map<string, ImportedSetlist>
  let removed: string[]
  /** The charts of a held import, and what the page put to be imported */
  let charts: Map<string, string> | Error
  let added: SongFileToAdd[]
  let taken: Partial<WaitingSong> | Error
  let user: { email: string } | null
  /** Who the Worker says leads each held import, by team ("<id> <team>"), and what it was asked */
  let leaders: Map<string, string | null | Error>
  let askedLeader: string[]
  const fakeImports = {
    list: async () =>
      [...held].map(([id, setlist]) => ({
        id,
        receivedAt: '2099-10-20T10:00:00.000Z',
        name: setlist.name,
        date: setlist.date,
        songs: setlist.songs.length,
      })),
    get: async (id: string) => {
      const setlist = held.get(id)
      if (!setlist) throw new TeamError('That setlist is not waiting any more', 404)
      return setlist
    },
    charts: async () => {
      if (charts instanceof Error) throw charts
      return charts
    },
    remove: async (id: string) => {
      removed.push(id)
      held.delete(id)
    },
    leader: async (id: string, team: string) => {
      askedLeader.push(`${id} ${team}`)
      const found = leaders.get(`${id} ${team}`) ?? null
      if (found instanceof Error) throw found
      return found
    },
  }
  const fakeSongs = {
    add: async (file: SongFileToAdd) => {
      if (taken instanceof Error) throw taken
      added.push(file)
      return {
        id: '01SONG',
        chart: { key: 'G', name: null },
        sheet: null,
        songSelect: false,
        lacks: [],
        ...taken,
      } as unknown as WaitingSong
    },
  }
  const startUrl = window.location.pathname + window.location.search

  beforeEach(async () => {
    visited = []
    held = new Map()
    removed = []
    charts = new Map()
    added = []
    taken = {}
    leaders = new Map()
    askedLeader = []
    user = null
    setRouter({
      navigate: async (url: string) => {
        visited.push(url)
        return true
      },
    })
    sessionStorage.removeItem(KEPT)
    before = getDefaultSpaceId()
    const space = await createSpace(`Email ${crypto.randomUUID().slice(0, 8)}`)
    spaceId = space.id
    setDefaultSpaceId(space.id)
    db = await openDefaultSpace()
  })

  afterEach(async () => {
    importer?.remove()
    setRouter(null)
    sessionStorage.removeItem(KEPT)
    window.history.replaceState(null, '', startUrl)
    db.db?.close()
    await deleteSpace(spaceId)
    setDefaultSpaceId(before)
  })

  /** A person of the space (what a setlist's leaderId points at) */
  async function addPerson(name: string, personEmail?: string) {
    const made = must(personFor(await db.getAllPeople(), { name, email: personEmail }))
    await db.savePeople(made.changed)
    return made.person
  }

  /**
   * The page at a route (/import-setlist by default), with the Worker's setlists from email faked. Its moves to
   * another /import-setlist route are made, as the router would; `inSafari` is a browser whose installed app keeps
   * its own data.
   */
  async function open(path = '/import-setlist', inSafari = false) {
    // (it may move before the fixture has handed it over)
    const go = async (url: string) => {
      visited.push(url)
      const page = document.querySelector<SetlistEmailImport>('setlist-email-import')
      if (page && url.startsWith('/import-setlist')) page.route = matchRoute(url)
    }
    importer = await fixture<SetlistEmailImport>(
      html`<setlist-email-import
        .route=${matchRoute(path) as Route}
        .imports=${fakeImports}
        .songs=${fakeSongs}
        .signedInUser=${async () => user}
        .go=${go}
        .device=${{ os: inSafari ? 'ios' : 'other', inAppBrowser: null, separateApp: inSafari }}
        .standalone=${false}
      ></setlist-email-import>`
    )
    await waitUntil(() => importer._state !== 'reading', 'the page to settle')
    return importer
  }
  /** Open it on an email to review */
  async function review(
    imported: ImportedSetlist,
    ...rest: Parameters<SetlistEmailImport['_review']> extends [unknown, ...infer R] ? R : never
  ) {
    await open()
    await importer._review(imported, ...rest)
    await importer.updateComplete
  }
  const text = () => importer.shadowRoot?.textContent?.replace(/\s+/g, ' ') ?? ''
  const $ = (selector: string) => importer.shadowRoot?.querySelector<HTMLElement>(selector) ?? null
  const $$ = (selector: string) => [
    ...(importer.shadowRoot?.querySelectorAll<HTMLElement>(selector) ?? []),
  ]
  const button = (label: RegExp) => $$('button').find(b => label.test(b.textContent ?? ''))
  const change = async (
    el: HTMLElement | null | undefined,
    set: (el: HTMLInputElement) => void
  ) => {
    const input = must(el) as HTMLInputElement
    set(input)
    input.dispatchEvent(
      new Event(input.type === 'checkbox' || input.type === 'radio' ? 'change' : 'input')
    )
    await importer.updateComplete
  }

  describe('before an email', () => {
    it('explains how to get one', async () => {
      await open()
      expect(text()).to.contain('Import a setlist from an email')
      expect(text()).to.contain('import@chordless.app')
      expect(importer._state).to.equal('pick')
    })

    it('goes back to what was being reviewed, with the decisions made', async () => {
      await createSong(chart('Alpha Song', '111'), {})
      const imported = email({ songs: [makeImportedSong('Alpha Song', { ccli: '111' })] })
      held.set('01ONE', imported)
      sessionStorage.setItem(
        KEPT,
        JSON.stringify({
          id: '01ONE',
          email: imported,
          rows: [{ include: false, pick: 'new', key: 'A', notes: 'again' }],
          unlisted: [],
        })
      )
      await open('/import-setlist/01ONE')
      await waitUntil(() => importer._state === 'review', 'the review')
      expect(importer._rows[0]).to.include({ include: false, key: 'A', notes: 'again' })
    })

    it('shows the email as it came when what was kept cannot be read, or has no email', async () => {
      held.set('01ONE', email({ songs: [makeImportedSong('Alpha Song')] }))
      for (const kept of ['{not json', JSON.stringify({ id: '01ONE', rows: [] })]) {
        sessionStorage.setItem(KEPT, kept)
        await open('/import-setlist/01ONE')
        await waitUntil(() => importer._state === 'review', 'the review')
        expect(importer._rows.map(row => row.song.title)).to.deep.equal(['Alpha Song'])
        importer.remove()
      }
    })
  })

  describe('the charts that came with it', () => {
    const PDF = 'Alpha Song.pdf'
    const LINES = ['The river runs away today', 'Over the mountain and under the sky']
    /** A chart of those lines, a chord to each word of the first */
    const song = (title: string, chords: string, head = '') => {
      const [first = '', second = ''] = LINES
      const words = first.split(' ').map((word, i) => {
        const chord = chords.split(' ')[i]
        return chord ? `[${chord}]${word}` : word
      })
      return `{title: ${title}}\n{key: G}\n${head}\n{comment: Verse}\n${words.join(' ')}\n[G]${second}\n`
    }
    const imported = (title = 'Alpha Song', over = {}) =>
      email({ songs: [makeImportedSong(title, { chartFilename: PDF, key: 'A', ...over })] })
    /** The review of an email with this chart of its one song */
    const withChart = async (chordpro: string, setlist = imported()) => {
      charts = new Map([[PDF, markedFromPdf(chordpro, [])]])
      held.set('01ONE', setlist)
      await open('/import-setlist/01ONE')
      await waitUntil(() => importer._state === 'review', 'the review')
      await importer.updateComplete
    }
    const said = () => must($('.chart')).textContent?.replace(/\s+/g, ' ').trim()

    it('says when a chart is the same as the library’s', async () => {
      await createSong(song('Alpha Song', 'G C D'), {})
      await withChart(song('Alpha Song', 'G C D'))
      expect(said()).to.equal('The emailed chart is the same.')
      expect($('.import-chart')).to.equal(null)
    })

    it('says which chords differ, and takes the chart through the steps of importing it', async () => {
      await createSong(song('Alpha Song', 'G C D'), {})
      await withChart(song('Alpha Song', 'G F D'))
      expect(said()).to.contain(
        'The emailed chart: One chord is not the same as yours: F on “river”.'
      )
      expect(said()).not.to.contain('another arrangement')
      must($('.import-chart')).click()
      await waitUntil(() => visited.at(-1)?.startsWith('/import-song'), 'the steps')
      expect(visited.at(-1)).to.equal(`/import-song/01SONG?email=01ONE&in=${spaceId}`)
      expect(added).to.deep.equal([
        { part: 'chart', content: markedFromPdf(song('Alpha Song', 'G F D'), []), name: PDF },
      ])
    })

    it('says when a chart looks like another arrangement', async () => {
      await createSong(song('Alpha Song', 'G C D'), {})
      await withChart(song('Alpha Song', 'G F# Bb Eb G#'))
      expect(said()).to.contain('and 1 more')
      expect(said()).to.contain('It looks like another arrangement.')
      expect(must($('.import-chart')).getAttribute('aria-label')).to.equal(
        'Import it as a new version: Alpha Song'
      )
    })

    it('starts from the variant the chart is closest to, and any other can be chosen', async () => {
      const main = await createSong(song('Alpha Song', 'G C D'), {})
      const other = await addChart(db, song('Alpha Song', 'G F Bb Eb'), {
        id: main.id,
        variantLabel: 'Sad',
        importSource: 'file',
        makeDefault: 'first',
      })
      await withChart(song('Alpha Song', 'G F Bb Eb'))
      const select = () => must($('select.variant')) as HTMLSelectElement
      expect(select().value).to.equal(other.uuid)
      expect(must(select().selectedOptions[0]).textContent).to.equal('Sad')
      expect(importer._chosen()[0]?.library.uuid).to.equal(other.uuid)
      select().value = main.uuid
      select().dispatchEvent(new Event('change'))
      await importer.updateComplete
      expect(said()).to.contain('chords are not the same as yours')
      expect(importer._chosen()[0]?.library.uuid).to.equal(main.uuid)
      // It is what the setlist has
      button(/Create setlist/)?.click()
      await waitUntil(() => visited.at(-1)?.startsWith('/setlist/'), 'the setlist')
      const [made] = await db.getAllSetlists()
      expect(made?.songs[0]).to.include({ songUuid: main.uuid, key: 'A' })
    })

    it('leaves a song that the setlist it updates has already the variant it has', async () => {
      const main = await createSong(song('Alpha Song', 'G C D'), {})
      await addChart(db, song('Alpha Song', 'G F Bb Eb'), {
        id: main.id,
        variantLabel: '',
        importSource: 'file',
        makeDefault: 'first',
      })
      await db.saveSetlist(
        makeSetlist({
          id: 'there',
          date: '2099-10-25',
          songs: [makeEntry({ songId: main.id, songUuid: main.uuid })],
        })
      )
      await withChart(song('Alpha Song', 'G F Bb Eb'))
      importer._chooseTarget('there')
      await importer.updateComplete
      expect($('select.variant')).to.equal(null)
      expect(said()).to.contain('The emailed chart is the same.')
    })

    it('finds a song by the words of its chart, for the person to confirm', async () => {
      const mine = await createSong(song('Quite Another Name', 'G C D'), {})
      await withChart(song('Alpha Song', 'G C D'))
      expect(text()).to.contain('Is it one of these?')
      expect(importer._rows[0]?.pick).to.equal(mine.uuid)
      expect(said()).to.equal('The emailed chart is the same.')
      // None of these: then it is one the library lacks
      await change($$('.candidates input').at(-1), input => {
        input.checked = true
      })
      await waitUntil(() => importer._rows[0]?.variants.length === 0, 'compared again')
      expect($('.chart')).to.equal(null)
      expect(must($('.match.none')).textContent).to.contain('Import the emailed chart')
    })

    it('puts the song that has the words before those of a close title', async () => {
      await createSong(chart('Alpha Song Again'), {})
      const mine = await createSong(song('Quite Another Name', 'G C D'), {})
      await withChart(song('Alpha Song', 'G C D'))
      const { match, pick } = must(importer._rows[0])
      expect(match.kind === 'possible' && match.candidates.map(({ title }) => title)).to.deep.equal(
        ['Quite Another Name', 'Alpha Song Again']
      )
      expect(pick).to.equal(mine.uuid)
    })

    it('compares with nothing for a song whose words are not on this device', async () => {
      const mine = await addChart(db, song('Alpha Song', 'G C D'), {
        variantLabel: '',
        importSource: 'songselect-lead-sheet',
        makeDefault: 'first',
      })
      await db.updateSong(mine.uuid, row => {
        row.chordproFileId = 'gone'
      })
      await withChart(song('Alpha Song', 'G C D'))
      expect(said()).to.contain('2 of its 2 lines have words that yours does not.')
      expect(importer._chosen()[0]?.library.uuid).to.equal(mine.uuid)
    })

    it('offers the chart of a song the library lacks, and has it when the page is come back to', async () => {
      await withChart(song('Alpha Song', 'G C D'))
      expect(must($('.match.none')).textContent).to.contain('Search SongSelect')
      must($('.import-chart')).click()
      await waitUntil(() => added.length, 'the chart to be added')
      await createSong(song('Alpha Song', 'G C D'), {})
      importer.remove()
      await open('/import-setlist/01ONE')
      await waitUntil(() => importer._state === 'review', 'the review')
      await importer.updateComplete
      expect(text()).to.contain('✓ In your library')
      expect(said()).to.equal('The emailed chart is the same.')
    })

    it('goes to the list for a chart that needs its lead sheet first', async () => {
      taken = { songSelect: true }
      await withChart(song('Alpha Song', 'G C D'))
      must($('.import-chart')).click()
      await waitUntil(() => visited.includes('/import-song'), 'the list')
    })

    it('says when a chart could not be brought, and tries again', async () => {
      taken = new Error('down')
      await withChart(song('Alpha Song', 'G C D'))
      must($('.import-chart')).click()
      await waitUntil(() => shownToast(), 'the message')
      expect(must(shownToast()).message).to.contain(
        'Could not import the emailed chart of Alpha Song'
      )
      taken = {}
      must(must(shownToast()).action).run()
      await waitUntil(() => added.length, 'the chart to be added')
      await clearToasts()
    })

    it('makes the setlist without the charts when they cannot be read', async () => {
      await createSong(song('Alpha Song', 'G C D'), {})
      charts = new Error('down')
      held.set('01ONE', imported())
      await open('/import-setlist/01ONE')
      await waitUntil(() => importer._state === 'review', 'the review')
      expect(text()).to.contain('✓ In your library')
      expect($('.chart')).to.equal(null)
    })

    it('keeps the date, the leader and what it updates while a chart is imported', async () => {
      const ann = await addPerson('Ann Example')
      await db.saveSetlist(makeSetlist({ id: 'there', date: '2099-10-25' }))
      const form = () => must($('setlist-details-form')) as SetlistDetailsForm
      const field = (name: string) =>
        must(form().shadowRoot?.querySelector<HTMLInputElement>(`[name="${name}"]`))
      const leave = async () => {
        must($('.import-chart')).click()
        await waitUntil(() => added.length, 'the chart to be added')
        added = []
        importer.remove()
        await open('/import-setlist/01ONE')
        await waitUntil(() => importer._state === 'review', 'the review')
        await importer.updateComplete
        await form().updateComplete
      }
      await withChart(song('Alpha Song', 'G C D'))
      expect(field('leader').value, 'the email’s leader is a new person').to.equal(
        importer._newLeader?.id
      )
      field('name').value = 'Harvest'
      field('date').value = '2099-11-01'
      await leave()
      expect(field('name').value).to.equal('Harvest')
      expect(field('date').value).to.equal('2099-11-01')
      expect(field('leader').value).to.equal(importer._newLeader?.id)
      // One of the people, and the setlist to update
      importer._chooseLeader(ann.id)
      importer._chooseTarget('there')
      importer._keepSong('title-x', true)
      await importer.updateComplete
      await form().updateComplete
      await leave()
      expect(field('leader').value).to.equal(ann.id)
      expect(importer._target).to.equal('there')
      expect([...importer._keepIds]).to.deep.equal(['title-x'])
      // Nobody
      importer._chooseLeader('')
      await importer.updateComplete
      await form().updateComplete
      await leave()
      expect(field('leader').value).to.equal('')
    })

    it('is as the email came when it is reset while the library is being looked at', async () => {
      await withChart(song('Alpha Song', 'G C D'))
      const name = () =>
        must(
          $('setlist-details-form')?.shadowRoot?.querySelector<HTMLInputElement>('[name="name"]')
        )
      name().value = 'Harvest'
      let give: (setlist: ImportedSetlist) => void = () => {}
      importer.imports = {
        ...fakeImports,
        get: () =>
          new Promise(resolve => {
            give = resolve
          }),
      }
      const looking = importer._refresh()
      must(button(/Reset to the email/)).click()
      await looking
      expect($('setlist-details-form'), 'there is no form while it is read').to.equal(null)
      give(imported())
      await waitUntil(() => importer._state === 'review', 'the review')
      await importer.updateComplete
      expect(name().value).to.equal('')
    })

    it('keeps a leader who was typed in, who is made with the setlist', async () => {
      const form = () => must($('setlist-details-form')) as SetlistDetailsForm
      const field = (name: string) =>
        must(form().shadowRoot?.querySelector<HTMLInputElement>(`[name="${name}"]`))
      await withChart(song('Alpha Song', 'G C D'))
      field('leader').value = 'other'
      field('leader').dispatchEvent(new Event('change'))
      await form().updateComplete
      field('leaderOther').value = 'Zoe New'
      // (twice: it is still a person to be made the second time)
      for (let i = 0; i < 2; i++) {
        must($('.import-chart')).click()
        await waitUntil(() => added.length > i, 'the chart to be added')
        importer.remove()
        await open('/import-setlist/01ONE')
        await waitUntil(() => importer._state === 'review', 'the review')
        await form().updateComplete
      }
      await createSong(song('Alpha Song', 'G C D'), {})
      await importer._refresh()
      await importer.updateComplete
      button(/Create setlist/)?.click()
      await waitUntil(() => visited.at(-1)?.startsWith('/setlist/'), 'the setlist')
      const [made] = await db.getAllSetlists()
      const zoe = (await db.getAllPeople()).find(({ name }) => name === 'Zoe New')
      expect(made?.leaderId).to.equal(must(zoe).id)
    })
  })

  describe('the space it goes into', () => {
    let otherId = ''
    afterEach(async () => {
      if (otherId) await deleteSpace(otherId)
      otherId = ''
    })
    const other = async () => {
      otherId = (await createSpace(`Other ${crypto.randomUUID().slice(0, 8)}`)).id
      return otherId
    }

    it('is the default space to start with', async () => {
      await review(email({ songs: [makeImportedSong('Alpha Song')] }))
      expect(importer._spaceId).to.equal(spaceId)
      expect(importer._spaces.map(space => space.id)).to.include(spaceId)
    })

    it('can be another, keeping what was decided, and the setlist is made there', async () => {
      await createSong(chart('Alpha Song', '111'), {})
      const otherSpace = await other()
      await review(email({ songs: [makeImportedSong('Alpha Song', { ccli: '111' })] }))
      await change($('.song .key'), input => {
        input.value = 'Bb'
      })
      const select = must($('select.space')) as HTMLSelectElement
      expect([...select.options].map(option => option.value)).to.include.members([
        spaceId,
        otherSpace,
      ])
      select.value = otherSpace
      select.dispatchEvent(new Event('change'))
      await waitUntil(
        // The local IndexedDB database changes early in _review. The previous
        // review stays visible until the new decisions have been saved.
        () =>
          importer._db?.dbName !== db.dbName &&
          importer._state === 'review' &&
          JSON.parse(sessionStorage.getItem(KEPT) ?? '{}').spaceId === otherSpace,
        'the saved review in the other space'
      )
      expect(importer._spaceId).to.equal(otherSpace)
      expect(importer._rows[0]?.key).to.equal('Bb', 'what was decided is kept')
      expect(JSON.parse(sessionStorage.getItem(KEPT) ?? '{}').spaceId).to.equal(otherSpace)
      // (the song is the first space's: it is copied into this one with the setlist)
      expect(importer._missing()).to.have.length(0)
      await importer._chooseSpace(otherSpace)

      await importer._save()
      const there = await openSpace(otherSpace)
      try {
        const [made] = await there.getAllSetlists()
        expect(made?.songs[0]?.key).to.equal('Bb')
        expect(await db.getAllSetlists()).to.have.length(0, 'not in the first space')
      } finally {
        there.db?.close()
      }
    })

    it('for a church’s team in its library, uses only the church’s songs, not the person’s own', async () => {
      const registryName = `registry-${crypto.randomUUID().slice(0, 8)}`
      const registry = new LibraryRegistry(registryName)
      await registry.init()
      const churchId = `c-${crypto.randomUUID().slice(0, 8)}`
      const team = await createSpace(`Team ${crypto.randomUUID().slice(0, 8)}`)
      await updateSpace(team.id, {
        team: { id: team.id, role: 'writer', churchId, followed: true },
      })
      const personal = await other()
      const mine = await openSpace(personal)
      await addSong(
        { db: mine },
        { uuid: 'own-song', title: 'Alpha Song', content: chart('Alpha Song', '111') }
      )
      mine.db?.close()
      await registry.putLibrary({
        id: `church-${churchId}`,
        kind: 'church',
        name: 'Church',
        movedFrom: [team.id],
        movedAt: 'NOW',
        syncAfter: 'pending',
      })
      forgetLibraries(registry)
      localStorage.setItem('libraries', '1')
      try {
        await review(email({ songs: [makeImportedSong('Alpha Song', { ccli: '111' })] }))
        await importer._chooseSpace(team.id)
        expect(importer._db?.dbName).to.equal(`church-${churchId}`)
        expect(importer._elsewhere.map(song => song.title)).to.not.include('Alpha Song')
        expect(importer._missing()).to.have.length(1, 'it has to be imported into the church')
      } finally {
        localStorage.removeItem('libraries')
        importer._db?.db?.close()
        registry.db?.close()
        forgetLibraries(new LibraryRegistry(`unused-${crypto.randomUUID().slice(0, 8)}`))
        await deleteSpace(team.id)
        for (const name of [registryName, `church-${churchId}`, team.id]) await deleteDatabase(name)
      }
    })

    describe('a church’s team, whose leaders are its worship leaders', () => {
      let teamId = ''
      const pat = {
        id: 'acct-pat',
        name: 'Pat Leader',
        emails: ['pat@example.com'],
        leaderEligible: true,
      }
      const ann = {
        id: 'acct-ann',
        name: 'Ann Member',
        emails: ['one@example.com'],
        leaderEligible: false,
      }
      beforeEach(async () => {
        const team = await createSpace(`Team ${crypto.randomUUID().slice(0, 8)}`)
        teamId = team.id
        await updateSpace(teamId, {
          team: { id: teamId, role: 'writer', churchId: 'c-email', followed: true },
        })
        // (as a sync brings them: a church's people are not written on a device otherwise)
        const there = await openSpace(teamId, 'sync')
        await there.savePeople(
          [pat, ann].map(person => ({
            ...person,
            createdDate: '2026-01-01T00:00:00Z',
            modifiedDate: '2026-01-01T00:00:00Z',
          }))
        )
        there.db?.close()
      })
      afterEach(async () => {
        importer?._db?.db?.close()
        await deleteSpace(teamId)
      })

      const made = async () => {
        const there = await openSpace(teamId)
        try {
          return { setlists: await there.getAllSetlists(), people: await there.getAllPeople() }
        } finally {
          there.db?.close()
        }
      }

      it('names a leader who is not a worship leader in words, makes nobody, and offers no "Other…"', async () => {
        // (the email's leader, one@example.com, is a member of the church, but not one who leads)
        await review(email())
        await importer._chooseSpace(teamId)
        expect(importer._inChurch).to.equal(true)
        expect(text()).to.contain("is not one of this church's worship leaders")
        const choice = must($('#leader-match')) as HTMLSelectElement
        expect([...choice.options].map(option => option.textContent?.trim())).to.deep.equal([
          'Just the name: Leader One',
          'Pat Leader',
        ])
        const form = importer.shadowRoot?.querySelector('setlist-details-form')
        expect(form?.allowOtherLeader).to.equal(false)

        await importer._save()
        const { setlists, people } = await made()
        expect(setlists).to.have.length(1)
        expect(setlists[0]?.leaderId).to.equal(undefined)
        expect(setlists[0]?.leaderName).to.equal('Leader One')
        expect(people.map(person => [person.id, person.emails])).to.have.deep.members([
          ['acct-pat', ['pat@example.com']],
          ['acct-ann', ['one@example.com']],
        ])
      })

      it('is led by a worship leader the email names, without learning an address for them', async () => {
        await review(email({ leader: { name: 'Pat Leader', email: 'pat.other@example.com' } }))
        await importer._chooseSpace(teamId)
        expect(importer._setlist.leaderId).to.equal('acct-pat')
        expect(text()).to.not.contain('is added to them')
        await importer._save()
        const { setlists, people } = await made()
        expect(setlists[0]?.leaderId).to.equal('acct-pat')
        expect(setlists[0]?.leaderName).to.equal(undefined)
        expect(people.find(person => person.id === 'acct-pat')?.emails).to.deep.equal([
          'pat@example.com',
        ])
      })

      /** A setlist waiting on the Worker, opened as the page opens one, and made for the team */
      const openHeld = async (leader: { name: string; email: string }) => {
        user = { email: 'me@example.com' }
        held.set('01ONE', email({ leader }))
        await open('/import-setlist/01ONE')
        await waitUntil(() => importer._state === 'review', 'the review')
        await importer._chooseSpace(teamId)
        await importer.updateComplete
      }

      it('is led by the worship leader the Worker finds by the email’s address, whatever the email calls them', async () => {
        // (a device has no address but its own for a church's people: only the Worker can tell)
        leaders.set(`01ONE ${teamId}`, 'acct-pat')
        await openHeld({ name: 'p j leader', email: 'pat.other@example.com' })
        expect(askedLeader).to.include(`01ONE ${teamId}`)
        expect(importer._match.kind).to.equal('match')
        expect(importer._setlist.leaderId).to.equal('acct-pat')
        await importer._save()
        const { setlists } = await made()
        expect(setlists[0]?.leaderId).to.equal('acct-pat')
        expect(setlists[0]?.leaderName).to.equal(undefined)
      })

      it('is found by the email’s name when the Worker knows no worship leader by that address', async () => {
        await openHeld({ name: 'Pat Leader', email: 'someone@example.com' })
        expect(askedLeader).to.include(`01ONE ${teamId}`)
        expect(importer._setlist.leaderId).to.equal('acct-pat')
      })

      it('is found by name when the Worker cannot be asked, and the name in words if nobody has it', async () => {
        leaders.set(`01ONE ${teamId}`, new Error('offline'))
        await openHeld({ name: 'Someone Else', email: 'someone@example.com' })
        expect(importer._setlist.leaderId).to.not.equal('acct-pat')
        await importer._save()
        const { setlists } = await made()
        expect(setlists[0]?.leaderName).to.equal('Someone Else')
      })

      it('does not ask the Worker of an email with no address', async () => {
        await openHeld({ name: 'Pat Leader', email: '' })
        expect(importer._setlist.leaderId).to.equal('acct-pat')
        expect(askedLeader).to.deep.equal([])
      })
    })

    it('is the one chosen before a reload', async () => {
      const otherSpace = await other()
      const imported = email({ songs: [makeImportedSong('Alpha Song')] })
      held.set('01ONE', imported)
      sessionStorage.setItem(
        KEPT,
        JSON.stringify({
          id: '01ONE',
          spaceId: otherSpace,
          email: imported,
          rows: [],
          unlisted: [],
        })
      )
      await open('/import-setlist/01ONE')
      await waitUntil(() => importer._state === 'review', 'the review')
      expect(importer._spaceId).to.equal(otherSpace)
      importer._db?.db?.close()
    })
  })

  describe('setlists waiting from email', () => {
    it('asks a signed-out person to sign in with their address', async () => {
      await open()
      expect(importer._state).to.equal('pick')
      expect(text()).to.contain('Sign in with the address you forward emails from')
    })

    it('says none is waiting', async () => {
      user = { email: 'me@example.com' }
      await open()
      expect(text()).to.contain('No setlist from an email is waiting for me@example.com')
    })

    it('opens the only one at once, in place of the list', async () => {
      user = { email: 'me@example.com' }
      held.set('01ONE', email({ songs: [makeImportedSong('Alpha Song')] }))
      await open()
      await waitUntil(() => importer._state === 'review', 'the review')
      expect(visited).to.deep.equal(['/import-setlist/01ONE'])
      expect(importer._email?.songs[0]?.title).to.equal('Alpha Song')
    })

    it('lists them when there are more, each a link to its own', async () => {
      user = { email: 'me@example.com' }
      held.set('01ONE', email({ name: 'Sunday', songs: [makeImportedSong('Alpha Song')] }))
      held.set('01TWO', email({ name: '', songs: [makeImportedSong('A'), makeImportedSong('B')] }))
      await open()
      const links = $$('.waiting a')
      expect(links.map(link => link.getAttribute('href'))).to.deep.equal([
        '/import-setlist/01ONE',
        '/import-setlist/01TWO',
      ])
      expect(links[0]?.textContent).to.match(/Sunday · received .* · 1 song$/)
      expect(links[1]?.textContent).to.match(/Setlist from an email · received .* · 2 songs$/)
      expect(visited).to.deep.equal([])
    })

    it('says one is not waiting any more, and shows the rest', async () => {
      user = { email: 'me@example.com' }
      held.set('01TWO', email({ songs: [makeImportedSong('Alpha Song')] }))
      await open('/import-setlist/01GONE')
      expect(text()).to.contain('That setlist is not waiting any more')
      expect($$('.waiting a')).to.have.length(1)
    })

    it('says so when the Worker cannot be asked', async () => {
      user = { email: 'me@example.com' }
      const list = fakeImports.list
      fakeImports.list = async () => {
        throw new Error('offline')
      }
      try {
        await open()
        expect(text()).to.contain('Could not look for setlists from email')
      } finally {
        fakeImports.list = list
      }
    })

    it('is removed once the setlist is made, and goes to it', async () => {
      await createSong(chart('Alpha Song', '111'), {})
      user = { email: 'me@example.com' }
      held.set('01ONE', email({ songs: [makeImportedSong('Alpha Song', { ccli: '111' })] }))
      await open('/import-setlist/01ONE')
      await waitUntil(() => importer._state === 'review', 'the review')
      await importer._save()
      expect(removed).to.deep.equal(['01ONE'])
      expect(visited.at(-1)).to.match(/^\/setlist\//)
    })

    it('can be dismissed, which goes back to the list, and keeps a review in progress to itself', async () => {
      user = { email: 'me@example.com' }
      held.set('01ONE', email({ songs: [makeImportedSong('Alpha Song')] }))
      held.set('01TWO', email({ songs: [makeImportedSong('Beta Song')] }))
      await open('/import-setlist/01ONE')
      await waitUntil(() => importer._state === 'review', 'the review')
      expect(JSON.parse(sessionStorage.getItem(KEPT) ?? '{}').id).to.equal('01ONE')
      button(/Dismiss/)?.click()
      await waitUntil(() => importer._state === 'pick', 'the list')
      expect(removed).to.deep.equal(['01ONE'])
      expect(sessionStorage.getItem(KEPT)).to.equal(null)
      expect($$('.waiting a').map(link => link.getAttribute('href'))).to.deep.equal([
        '/import-setlist/01TWO',
      ])
    })

    it('says so when it cannot be dismissed', async () => {
      user = { email: 'me@example.com' }
      held.set('01ONE', email({ songs: [makeImportedSong('Alpha Song')] }))
      await open('/import-setlist/01ONE')
      await waitUntil(() => importer._state === 'review', 'the review')
      const remove = fakeImports.remove
      fakeImports.remove = async () => {
        throw new Error('offline')
      }
      try {
        await importer._dismiss()
        await importer.updateComplete
        expect(text()).to.contain('Could not look for setlists from email')
        expect(importer._state).to.equal('review')
      } finally {
        fakeImports.remove = remove
      }
    })

    it('starts one over from the email as it came', async () => {
      user = { email: 'me@example.com' }
      held.set('01ONE', email({ songs: [makeImportedSong('Alpha Song')] }))
      await open('/import-setlist/01ONE')
      await waitUntil(() => importer._state === 'review', 'the review')
      must(importer._rows[0]).notes = 'changed'
      importer._keep()
      importer._startAgain()
      await waitUntil(() => importer._state === 'review', 'the review again')
      expect(importer._rows[0]?.notes).to.equal('')
    })

    it('says why one could not be opened, when it is not that it has gone', async () => {
      user = { email: 'me@example.com' }
      const get = fakeImports.get
      fakeImports.get = async () => {
        throw new Error('offline')
      }
      try {
        await open('/import-setlist/01ONE')
        expect(text()).to.contain('Could not look for setlists from email')
        expect(importer._shownId).to.equal(null)
      } finally {
        fakeImports.get = get
      }
    })

    it('goes to the setlist made even when the import cannot be removed', async () => {
      await createSong(chart('Alpha Song', '111'), {})
      user = { email: 'me@example.com' }
      held.set('01ONE', email({ songs: [makeImportedSong('Alpha Song', { ccli: '111' })] }))
      await open('/import-setlist/01ONE')
      await waitUntil(() => importer._state === 'review', 'the review')
      const remove = fakeImports.remove
      fakeImports.remove = async () => {
        throw new Error('offline')
      }
      try {
        await importer._save()
        expect(visited.at(-1)).to.match(/^\/setlist\//)
      } finally {
        fakeImports.remove = remove
      }
    })

    it('asks each time when the browser keeps nothing', async () => {
      const storage = Object.getPrototypeOf(localStorage) as Storage
      const { getItem, setItem } = storage
      storage.getItem = () => {
        throw new Error('blocked')
      }
      storage.setItem = () => {
        throw new Error('blocked')
      }
      try {
        await open('/import-setlist', true)
        expect(importer._state).to.equal('choose')
        button(/Carry on in this browser/)?.click()
        await waitUntil(() => importer._state === 'pick', 'the list')
      } finally {
        storage.getItem = getItem
        storage.setItem = setItem
      }
    })

    it('goes back to the list when the route does', async () => {
      user = { email: 'me@example.com' }
      held.set('01ONE', email({ songs: [makeImportedSong('Alpha Song')] }))
      held.set('01TWO', email({ songs: [makeImportedSong('Beta Song')] }))
      await open('/import-setlist/01ONE')
      await waitUntil(() => importer._state === 'review', 'the review')
      importer.route = matchRoute('/import-setlist')
      await waitUntil(() => importer._state === 'pick', 'the list')
      expect($$('.waiting a')).to.have.length(2)
    })

    it('in a browser whose app keeps its own data, says it is waiting in the app until told to carry on here', async () => {
      user = { email: 'me@example.com' }
      held.set('01ONE', email({ songs: [makeImportedSong('Alpha Song')] }))
      localStorage.removeItem('chordless:email-import-in-browser')
      try {
        await open('/import-setlist', true)
        expect(importer._state).to.equal('choose')
        expect(text()).to.contain('open the app and go to Import a Setlist')
        button(/Carry on in this browser/)?.click()
        await waitUntil(() => importer._state === 'review', 'the review')
        importer.remove()
        // (asked once)
        await open('/import-setlist', true)
        expect(importer._state).to.not.equal('choose')
      } finally {
        localStorage.removeItem('chordless:email-import-in-browser')
      }
    })
  })

  describe('the review', () => {
    it('shows the songs of the email, found in the library, or not', async () => {
      await createSong(chart('Alpha Song', '111'), {})
      await review(
        email({
          songs: [
            makeImportedSong('Alpha Song', { ccli: '111', listed: 'Alpha (chorus)' }),
            makeImportedSong('Totally New Song', { ccli: '2222222' }),
            makeImportedSong('Another New Song'),
          ],
        })
      )
      expect(text()).to.contain('Sunday 25th October')
      expect(text()).to.contain('1. Alpha Song')
      expect(text()).to.contain('listed as “Alpha (chorus)”')
      expect(text()).to.contain('✓ In your library')
      expect(text()).to.contain('Open it on SongSelect')
      expect(text()).to.contain('Search SongSelect for it')
      expect(text()).to.contain('2 songs are not in your library yet')
      expect((button(/Create setlist/) as HTMLButtonElement).disabled).to.equal(true)
    })

    it('says one song is missing in the singular', async () => {
      await review(email({ songs: [makeImportedSong('Totally New Song')] }))
      expect(text()).to.contain('1 song is not in your library yet')
      expect(text()).to.contain(
        'Open it on SongSelect'
          .replace('Open it on', 'Search')
          .replace('Search SongSelect', 'Search SongSelect')
      )
    })

    it('has no name, whatever the email’s subject, so its type is the day’s', async () => {
      // (2099-10-25 is a Sunday)
      await review(email({ name: 'Encounter' }))
      expect(importer._setlist).to.include({ name: '', type: 'Church Service' })
      // (the subject still says which email it was)
      expect(text()).to.contain('Encounter')
      // (a Wednesday)
      await review(email({ name: 'Encounter', date: '2099-10-21' }))
      expect(importer._setlist.type).to.equal('Prayer Meeting')
    })

    it('says what is doubtful about the email', async () => {
      await review(email({ dateWarning: 'Its weekday is wrong', date: '', orderFromList: false }))
      expect(text()).to.contain('Its weekday is wrong. Check the date below.')
      expect(text()).to.contain('The email gave no date')
      expect(text()).to.contain('no list of songs')
      expect(importer._setlist.date).to.match(/^\d{4}-\d{2}-\d{2}$/)
    })

    it('says a chart was taken for a song by elimination', async () => {
      await createSong(chart('Holy Is The Lord'), {})
      await review(
        email({
          songs: [
            makeImportedSong('Holy Is The Lord', {
              pairedBy: 'elimination',
              listed: 'Holy Is The Lord',
            }),
          ],
        })
      )
      expect(text()).to.contain('in the same key, and no other song was left')
    })

    it('lists charts attached but not in the list, for the person to add', async () => {
      await createSong(chart('Extra Song'), {})
      await review(email({ unlisted: [makeImportedSong('Extra Song')] }))
      expect(text()).to.contain('Charts attached but not in the list')
      expect(importer._unlisted[0].include).to.equal(false)
      await change($('input[aria-label="Add Extra Song"]'), el => {
        el.checked = true
      })
      expect(importer._unlisted[0].include).to.equal(true)
    })

    it('offers the songs it might be, and says when they were found by their words', async () => {
      await createSong(chart('Amazing Grace'), {})
      await createSong(
        chart('Great Is Thy Faithfulness', '', 'D').replace('words', 'oh how sweet the sound'),
        {}
      )
      await review(
        email({
          songs: [
            makeImportedSong('Amazing Grace Medley'),
            makeImportedSong('how sweet the sound'),
          ],
        })
      )
      expect(text()).to.contain('Is it one of these?')
      expect(text()).to.contain('No song has that title, but its words are in these:')
      expect(text()).to.contain('None of these')
      expect(importer._rows[0].pick).to.not.equal('new')
      expect(importer._rows[1].pick).to.equal('new')
    })
  })

  describe('what the person decides', () => {
    it('is kept, and survives a reload', async () => {
      await createSong(chart('Alpha Song', '111'), {})
      await review(email({ songs: [makeImportedSong('Alpha Song', { ccli: '111' })] }))
      await change($('input.key'), el => {
        el.value = 'A'
      })
      await change($('.note textarea'), el => {
        el.value = 'four times'
      })
      const kept = JSON.parse(must(sessionStorage.getItem(KEPT)))
      expect(kept.rows[0]).to.include({ key: 'A', notes: 'four times', include: true })
    })

    it('leaves a song out, and takes it back', async () => {
      await createSong(chart('Alpha Song', '111'), {})
      await review(
        email({
          songs: [makeImportedSong('Alpha Song', { ccli: '111' }), makeImportedSong('Missing One')],
        })
      )
      await change($('input[aria-label="Include Alpha Song"]'), el => {
        el.checked = false
      })
      expect(importer._rows[0].include).to.equal(false)
      expect(importer._chosen()).to.have.length(0)
      button(/Leave it out/)?.click()
      await importer.updateComplete
      expect(importer._rows[1].include).to.equal(false)
      expect(text()).to.contain('Not in your library.')
      expect(importer._missing()).to.have.length(0)
    })

    it('picks one of the songs it might be, or none, which then has to be imported', async () => {
      await createSong(chart('Amazing Grace'), {})
      await review(email({ songs: [makeImportedSong('Amazing Grace Medley')] }))
      const radios = $$('.candidates input[type="radio"]') as HTMLInputElement[]
      expect(radios).to.have.length(2)
      await change(radios[1], el => {
        el.checked = true
      })
      expect(importer._rows[0].pick).to.equal('new')
      expect(importer._missing()).to.have.length(1)
      expect(text()).to.contain('Search SongSelect for it')
      await change($$('.candidates input[type="radio"]')[0], el => {
        el.checked = true
      })
      expect(importer._missing()).to.have.length(0)
    })

    it('is reset to what the email said', async () => {
      held.set('01ONE', email({ songs: [makeImportedSong('Alpha Song', { key: 'G' })] }))
      await open('/import-setlist/01ONE')
      await waitUntil(() => importer._state === 'review', 'the review')
      await importer.updateComplete
      await change($('.song .key'), input => {
        input.value = 'Bb'
      })
      expect(importer._rows[0]?.key).to.equal('Bb')
      button(/Reset to the email/)?.click()
      await waitUntil(
        () => importer._state === 'review' && importer._rows[0]?.key === 'G',
        'the email’s key'
      )
    })

    it('has nothing to keep with no email, and does not mind storage being off', async () => {
      await open()
      importer._keep()
      expect(sessionStorage.getItem(KEPT)).to.equal(null)
      const realSet = Storage.prototype.setItem
      const realRemove = Storage.prototype.removeItem
      // (only the session's: the rest of the app keeps using storage)
      Storage.prototype.setItem = function (key: string, value: string) {
        if (this === sessionStorage) throw new Error('full')
        return realSet.call(this, key, value)
      }
      Storage.prototype.removeItem = function (key: string) {
        if (this === sessionStorage) throw new Error('off')
        return realRemove.call(this, key)
      }
      try {
        await importer._review(email())
        importer._forget()
      } finally {
        Storage.prototype.setItem = realSet
        Storage.prototype.removeItem = realRemove
      }
    })
  })

  describe('the library, looked at again', () => {
    it('finds a song that was imported from SongSelect meanwhile, on coming back', async () => {
      await review(email({ songs: [makeImportedSong('Arrives Later', { ccli: '9999999' })] }))
      expect(importer._missing()).to.have.length(1)
      await createSong(chart('Arrives Later', '9999999'), {})
      Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true })
      document.dispatchEvent(new Event('visibilitychange'))
      await waitUntil(() => importer._missing().length === 0, 'the song to be found')
      window.dispatchEvent(new Event('focus'))
    })

    it('does nothing when the page is hidden, or when nothing is being reviewed', async () => {
      await open()
      await importer._refresh()
      await review(email())
      Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true })
      try {
        document.dispatchEvent(new Event('visibilitychange'))
      } finally {
        delete (document as { visibilityState?: unknown }).visibilityState
      }
    })

    it('keeps what it had when the library cannot be read', async () => {
      await review(email({ songs: [makeImportedSong('Whatever')] }))
      const real = Object.getPrototypeOf(db).getAllSongs
      Object.getPrototypeOf(db).getAllSongs = () => Promise.reject(new Error('unreadable'))
      try {
        await importer._refresh()
      } finally {
        Object.getPrototypeOf(db).getAllSongs = real
      }
      expect(importer._rows).to.have.length(1)
    })
  })

  describe('the leader', () => {
    it('is the person the email’s address belongs to, whatever name the email gave', async () => {
      const known = await addPerson('Leader 1', 'one@example.com')
      await review(email({ leader: { name: 'L. One', email: 'ONE@example.com' } }))
      expect(importer._setlist.leaderId).to.equal(known.id)
      expect(importer._pendingPeople).to.deep.equal([])
    })

    it('is the person of that name when the email has none', async () => {
      const known = await addPerson('Leader One')
      await review(email({ leader: { name: 'leader one', email: '' } }))
      expect(importer._setlist.leaderId).to.equal(known.id)
    })

    it('is a new person, chosen in the form but only stored with the setlist', async () => {
      await createSong(chart('Alpha Song', '111'), {})
      await review(email({ songs: [makeImportedSong('Alpha Song', { ccli: '111' })] }))
      const id = importer._setlist.leaderId
      expect(id).to.be.ok
      expect(importer._people.map(each => each.name)).to.include('Leader One')
      expect(await db.getAllPeople()).to.deep.equal([])
      button(/Create setlist/)?.click()
      await waitUntil(() => visited.length === 1, 'the page to go to the setlist')
      const [saved] = await db.getAllSetlists()
      expect(saved.leaderId).to.equal(id)
      const stored = must((await db.getAllPeople()).find(each => each.id === id))
      expect(stored.emails).to.deep.equal(['one@example.com'])
    })

    const control = () => $('#leader-match') as HTMLSelectElement | null
    const choose = async (value: string) => {
      must(control()).value = value
      must(control()).dispatchEvent(new Event('change'))
      await importer.updateComplete
    }
    const make = async () => {
      button(/Create setlist/)?.click()
      await waitUntil(() => visited.length === 1, 'the page to go to the setlist')
      return must((await db.getAllSetlists())[0])
    }
    const withSong = () => email({ songs: [makeImportedSong('Alpha Song', { ccli: '111' })] })

    it('asks nothing of a leader known by their address', async () => {
      await addPerson('Leader One', 'one@example.com')
      await review(email())
      expect(control()).to.equal(null)
    })

    it('says a leader is known by name, and adds the new address to them with the setlist', async () => {
      await createSong(chart('Alpha Song', '111'), {})
      const known = await addPerson('Leader One', 'old@example.com')
      await review(withSong())
      expect(text()).to.contain('is Leader One by name')
      expect(text()).to.contain('one@example.com is added to them')
      expect(control()?.value).to.equal(known.id)
      expect(must(await db.getPerson(known.id)).emails).to.deep.equal(['old@example.com'])

      expect((await make()).leaderId).to.equal(known.id)

      expect(must(await db.getPerson(known.id)).emails).to.deep.equal([
        'old@example.com',
        'one@example.com',
      ])
    })

    it('suggests the person a short name might be, and offers the others and a new person', async () => {
      await createSong(chart('Alpha Song', '111'), {})
      const tom = await addPerson('Tom Smith', 'tom@example.com')
      await addPerson('Ann Lee', 'ann@example.com')
      await review({
        ...withSong(),
        leader: { name: 'Tom S.', email: 'tom@other.org' },
      })
      expect(text()).to.contain('might be one of your people')
      expect(control()?.value).to.equal(tom.id)
      expect([...(control()?.options ?? [])].map(o => o.text)).to.deep.equal([
        'A new person: Tom S.',
        'Ann Lee',
        'Tom Smith',
      ])

      expect((await make()).leaderId).to.equal(tom.id)
      expect(must(await db.getPerson(tom.id)).emails).to.include('tom@other.org')
    })

    it('makes a new person of a leader nobody knows, or lets the person say who they are', async () => {
      await createSong(chart('Alpha Song', '111'), {})
      const ann = await addPerson('Ann Lee', 'ann@example.com')
      await review(withSong())
      expect(text()).to.contain('is not one of your people yet')
      expect(control()?.value).to.equal(NEW_PERSON)
      expect(text()).to.not.contain('is added to them')

      await choose(ann.id)
      expect(importer._setlist.leaderId).to.equal(ann.id)
      expect(text()).to.contain('one@example.com is added to them')
      await choose(NEW_PERSON)
      expect(importer._setlist.leaderId).to.not.equal(ann.id)

      const saved = await make()
      const leader = must((await db.getAllPeople()).find(each => each.id === saved.leaderId))
      expect(leader.name).to.equal('Leader One')
      expect(must(await db.getPerson(ann.id)).emails).to.deep.equal(['ann@example.com'])
    })

    it('has no one to ask about when the email names no leader', async () => {
      await review(email({ leader: { name: '', email: '' } }))
      expect(control()).to.equal(null)
    })

    it('shows a leader known only by address by it', async () => {
      await review(email({ leader: { name: '', email: 'x@example.com' } }))
      expect(text()).to.contain('x@example.com')
      expect(control()?.value).to.equal(NEW_PERSON)
    })

    it('is not stored when another leader is chosen for the setlist', async () => {
      await createSong(chart('Alpha Song', '111'), {})
      const other = await addPerson('Someone Else', 'else@example.com')
      await review(email({ songs: [makeImportedSong('Alpha Song', { ccli: '111' })] }))
      await importer._save({
        date: '2099-10-25',
        time: '10:30',
        type: 'Church Service',
        name: '',
        leaderId: other.id,
      })
      expect((await db.getAllPeople()).map(each => each.name)).to.deep.equal(['Someone Else'])
    })
  })

  describe('making the setlist', () => {
    async function ready() {
      await createSong(chart('Alpha Song', '111'), {})
      await createSong(chart('Bravo Song', '222', 'D'), {})
      await review(
        email({
          songs: [
            makeImportedSong('Alpha Song', { ccli: '111', key: 'A', tempo: 90 }),
            makeImportedSong('Bravo Song', { ccli: '222', key: 'D', notes: 'drop out' }),
          ],
        })
      )
    }

    it('has the note as the person left it, which a reload does not lose', async () => {
      await createSong(chart('Alpha Song', '111'), {})
      const song = makeImportedSong('Alpha Song', { ccli: '111' })
      await review(email({ note: 'Practice at 9\nBring a coat', songs: [song] }))
      await change($('#setlist-note'), el => {
        expect(el.value).to.equal('Practice at 9\nBring a coat')
        el.value = 'Practice at 9 '
      })
      expect(JSON.parse(sessionStorage.getItem(KEPT) ?? '{}').note).to.equal('Practice at 9 ')
      expect($('#use-note'), 'nothing to choose: it is a new setlist').to.equal(null)
      button(/Create setlist/)?.click()
      await waitUntil(() => visited.length === 1, 'the page to go to the setlist')
      expect(must((await db.getAllSetlists())[0]).note).to.equal('Practice at 9')
    })

    it('is made with the songs in order, and the page goes to it', async () => {
      await ready()
      const seen: string[] = []
      importer.addEventListener(SetlistEmailImportedEvent.type, event =>
        seen.push((event as SetlistEmailImportedEvent).url)
      )
      button(/Create setlist/)?.click()
      await waitUntil(() => visited.length === 1, 'the page to go to the setlist')
      expect(visited[0]).to.match(/^\/setlist\//)
      expect(seen).to.deep.equal(visited)
      const [setlist] = await db.getAllSetlists()
      expect(setlist.songs.map(entry => [entry.key, entry.tempo, entry.notes])).to.deep.equal([
        ['A', 90, ''],
        ['D', null, 'drop out'],
      ])
      expect(sessionStorage.getItem(KEPT)).to.equal(null)
    })

    it('is made from the details the page worked out when it is not given others', async () => {
      await ready()
      await importer._save()
      await waitUntil(() => visited.length === 1, 'the page to go to the setlist')
      // (no name: the subject is not the setlist's; a Sunday's is that day's service)
      expect((await db.getAllSetlists())[0]).to.include({ name: '', type: 'Church Service' })
    })

    it('is made without a leader when the page worked out none', async () => {
      await ready()
      importer._setlist.leaderId = undefined
      await importer._save()
      await waitUntil(() => visited.length === 1, 'the page to go to the setlist')
      expect('leaderId' in (await db.getAllSetlists())[0]).to.equal(false)
    })

    it('stays where it is when the listener cancels the move', async () => {
      await ready()
      importer.addEventListener(SetlistEmailImportedEvent.type, event => event.preventDefault())
      button(/Create setlist/)?.click()
      await waitUntil(
        () => db.getAllSetlists().then(all => all.length === 1) as never,
        'the setlist'
      )
      await nothingFor(50)
      expect(visited).to.deep.equal([])
    })

    it('says why it could not be made, and goes back to the review', async () => {
      await ready()
      const real = Object.getPrototypeOf(db).saveSetlist
      Object.getPrototypeOf(db).saveSetlist = () => Promise.reject(new Error('disk full'))
      try {
        button(/Create setlist/)?.click()
        await waitUntil(() => importer._error, 'the failure to be shown')
      } finally {
        Object.getPrototypeOf(db).saveSetlist = real
      }
      expect(importer._error).to.contain('Could not create the setlist.')
      expect(importer._error).to.not.contain('disk full')
      expect(importer._state).to.equal('review')
    })

    it('is not made while a song is missing, or with no database', async () => {
      await review(email({ songs: [makeImportedSong('Not Here')] }))
      await importer._save()
      expect((await db.getAllSetlists()).length).to.equal(0)
      importer._db = null
      await importer._save()
      expect(() => importer._reviewed(importer._rows[0])).to.throw('is not in the library')
    })

    it('has a song of another database copied into the library with it', async () => {
      const other = await createSpace(`Other ${crypto.randomUUID().slice(0, 8)}`)
      const shared = new (await import('../src/js/db.ts')).ChordlessDB(other.id)
      await shared.init()
      await addChart(shared, chart('Shared Only Song', '7654321'), {
        variantLabel: 'Shared',
        importSource: 'test',
        makeDefault: 'first',
      })
      shared.db?.close()
      try {
        await review(email({ songs: [makeImportedSong('Shared Only Song', { ccli: '7654321' })] }))
        expect(text()).to.contain('copied into your library')
        button(/Create setlist/)?.click()
        await waitUntil(() => visited.length === 1, 'the page to go to the setlist')
        expect((await db.getAllSongs()).map(song => song.title)).to.include('Shared Only Song')
      } finally {
        await deleteDatabase(other.id)
        await deleteSpace(other.id)
      }
    })
  })

  describe('updating the setlist of that date', () => {
    async function withSetlist() {
      await createSong(chart('Alpha Song', '111'), {})
      await createSong(chart('Bravo Song', '222', 'D'), {})
      const alpha = must((await db.getAllSongs()).find(song => song.title === 'Alpha Song'))
      const bravo = must((await db.getAllSongs()).find(song => song.title === 'Bravo Song'))
      await db.saveSetlist(
        makeSetlist({
          id: 'have',
          date: '2099-10-25',
          name: 'Mine',
          leaderId: (await addPerson('Leader One', 'one@example.com')).id,
          songs: [
            makeEntry({ order: 0, songId: bravo.id, songUuid: bravo.uuid, key: 'D' }),
            makeEntry({ order: 1, songId: alpha.id, songUuid: alpha.uuid, key: 'G' }),
          ],
        })
      )
      await review(
        email({
          songs: [makeImportedSong('Alpha Song', { ccli: '111', key: 'A' })],
        })
      )
    }

    it('is offered, and chosen when it is the leader’s', async () => {
      await withSetlist()
      expect(text()).to.contain('You already have a setlist for')
      expect(importer._target).to.equal('have')
      expect(text()).to.contain('Changes to Mine')
      expect(text()).to.contain('key G → A')
      expect(button(/Update setlist/)).to.not.equal(undefined)
      expect(text()).to.contain('Its date, name, time and leader are left as they are.')
    })

    it('lets a song the email lacks be kept, or not', async () => {
      await withSetlist()
      expect(text()).to.contain('Keep Bravo Song')
      await change($('.changes input[type="checkbox"]'), el => {
        el.checked = true
      })
      expect(importer._keepIds.size).to.equal(1)
      await change($('.changes input[type="checkbox"]'), el => {
        el.checked = false
      })
      expect(importer._keepIds.size).to.equal(0)
    })

    it('says when nothing changes', async () => {
      await createSong(chart('Alpha Song', '111'), {})
      const alpha = must((await db.getAllSongs())[0])
      await db.saveSetlist(
        makeSetlist({
          id: 'same',
          date: '2099-10-25',
          leaderId: (await addPerson('Leader One', 'one@example.com')).id,
          songs: [makeEntry({ order: 0, songId: alpha.id, songUuid: alpha.uuid, key: 'G' })],
        })
      )
      await review(email({ songs: [makeImportedSong('Alpha Song', { ccli: '111', key: 'G' })] }))
      expect(text()).to.contain('nothing changes')
      // (a note to add is a change)
      await review(
        email({
          note: 'Practice at 9',
          songs: [makeImportedSong('Alpha Song', { ccli: '111', key: 'G' })],
        })
      )
      expect(text()).to.not.contain('nothing changes')
    })

    it('is changed, in the email’s order', async () => {
      await withSetlist()
      await change($('.changes input[type="checkbox"]'), el => {
        el.checked = true
      })
      button(/Update setlist/)?.click()
      await waitUntil(() => visited.length === 1, 'the page to go to the setlist')
      expect(visited[0]).to.equal('/setlist/have')
      const updated = must(await db.getSetlist('have'))
      expect(updated.name).to.equal('Mine')
      expect(updated.songs).to.have.length(2)
      expect(updated.songs[0].key).to.equal('A')
    })

    describe('and the note', () => {
      const alphaIn = { songs: [makeImportedSong('Alpha Song', { ccli: '111', key: 'A' })] }
      const use = () => $('#use-note') as HTMLInputElement | null
      const update = async () => {
        button(/Update setlist/)?.click()
        await waitUntil(() => visited.length === 1, 'the page to go to the setlist')
        return must(await db.getSetlist('have')).note
      }
      const again = async (own: string | undefined, note: string | undefined) => {
        await withSetlist()
        await db.saveSetlist({ ...must(await db.getSetlist('have')), note: own })
        await review(email({ ...alphaIn, note }))
      }

      it('is given to a setlist with none, unless that is unticked', async () => {
        await again(undefined, 'Practice at 9')
        expect(use()?.checked).to.equal(true)
        expect(await update()).to.equal('Practice at 9')
      })

      it('is not given when it is unticked', async () => {
        await again(undefined, 'Practice at 9')
        await change(use(), el => {
          el.checked = false
        })
        expect(await update()).to.equal(undefined)
      })

      it('leaves the setlist’s own note, which is shown, unless it is ticked', async () => {
        await again('Bring a coat', 'Practice at 9')
        expect(use()?.checked).to.equal(false)
        expect(text()).to.contain('Bring a coat')
        expect(await update()).to.equal('Bring a coat')
      })

      it('takes the place of the setlist’s own when it is ticked', async () => {
        await again('Bring a coat', 'Practice at 9')
        await change(use(), el => {
          el.checked = true
        })
        expect(await update()).to.equal('Practice at 9')
      })

      it('has nothing to tick when the email says nothing', async () => {
        await again('Bring a coat', undefined)
        expect(use()).to.equal(null)
        expect(await update()).to.equal('Bring a coat')
      })
    })

    it('can be turned down for a new setlist, whose details are then asked for', async () => {
      await withSetlist()
      const details = () => must($('setlist-details-form')?.parentElement)
      expect(details().hidden, 'no details to give while updating').to.equal(true)
      await change($$('input[name="target"]').at(-1), el => {
        el.checked = true
      })
      expect(importer._target).to.equal('new')
      expect(importer._updating()).to.equal(undefined)
      expect(details().hidden).to.equal(false)
      expect(button(/Create setlist/)).to.not.equal(undefined)
      await change($$('input[name="target"]')[0], el => {
        el.checked = true
      })
      expect(importer._target).to.equal('have')
    })

    it('points out a setlist of that date that is not the leader’s, and makes a new one until told', async () => {
      await db.saveSetlist(
        makeSetlist({
          id: 'theirs',
          date: '2099-10-25',
          leaderId: (await addPerson('Someone Else', 'else@example.com')).id,
        })
      )
      await review(email())
      expect(text()).to.contain('You already have a setlist for')
      expect($('fieldset a')?.getAttribute('href')).to.equal('/setlist/theirs')
      expect(importer._target).to.equal('new')
    })

    it('is not chosen when two setlists of that date are the leader’s', async () => {
      await db.saveSetlist(
        makeSetlist({
          id: 'one',
          date: '2099-10-25',
          leaderId: (await addPerson('Leader One', 'one@example.com')).id,
        })
      )
      await db.saveSetlist(
        makeSetlist({
          id: 'two',
          date: '2099-10-25',
          leaderId: (await addPerson('Leader One', 'one@example.com')).id,
        })
      )
      await review(email())
      expect(importer._target).to.equal('new')
      expect(text()).to.contain('You already have setlists for')
    })
  })

  describe('being cancelled', () => {
    it('goes back to the import page', async () => {
      await review(email())
      button(/Cancel/)?.click()
      expect(visited).to.deep.equal(['/import-song'])
    })
  })

  describe('what is made up for', () => {
    it('is the signed-in user as leader when the email has none, and as who made the setlist', async () => {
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
        await createSong(chart('Alpha Song', '111'), {})
        await review(
          email({
            name: '',
            leader: { name: '', email: '' },
            songs: [makeImportedSong('Alpha Song', { ccli: '111' })],
          })
        )
        const ann = must((await db.getAllPeople()).find(each => each.name === 'Ann Smith'))
        expect(importer._setlist.leaderId).to.equal(ann.id)
        expect(ann.emails).to.deep.equal(['ann@example.com'])
        expect(text()).to.contain('Setlist from an email')
        button(/Create setlist/)?.click()
        await waitUntil(() => visited.length === 1, 'the page to go to the setlist')
        expect((await db.getAllSetlists())[0].createdBy).to.equal('ann@example.com')
      } finally {
        auth.uninstall()
      }
    })

    it('is no leader when the email has none and nobody is signed in', async () => {
      await review(email({ leader: { name: '', email: '' } }))
      expect(importer._setlist.leaderId).to.equal('')
    })

    it('is the song’s own title, shown when the library calls it something else', async () => {
      await createSong(chart('Alpha Song (Live)', '111'), {})
      await review(email({ songs: [makeImportedSong('Alpha Song', { ccli: '111' })] }))
      expect(text()).to.contain('✓ In your library: Alpha Song (Live)')
    })

    it('keeps the person’s pick, even of none, when the library is looked at again', async () => {
      await createSong(chart('Amazing Grace'), {})
      await review(email({ songs: [makeImportedSong('Amazing Grace Medley')] }))
      importer._change(importer._rows[0], { pick: 'new' })
      await importer._refresh()
      expect(importer._rows[0].pick).to.equal('new')
      const [candidate] =
        importer._rows[0].match.kind === 'possible' ? importer._rows[0].match.candidates : []
      importer._change(importer._rows[0], { pick: candidate.uuid })
      await importer._refresh()
      expect(importer._rows[0].pick).to.equal(candidate.uuid)
    })

    it('picks the best candidate when the one wanted is no longer there, and falls back to it', async () => {
      await createSong(chart('Amazing Grace'), {})
      await review(email({ songs: [makeImportedSong('Amazing Grace Medley')] }))
      const match = importer._rows[0].match
      expect(importer._pickFor(match, 'gone')).to.equal(
        match.kind === 'possible' ? match.candidates[0].uuid : ''
      )
      importer._rows[0].pick = 'gone'
      expect(importer._reviewed(importer._rows[0]).library.title).to.equal('Amazing Grace')
    })

    it('names a setlist of that date by its type when it has no name, and its leader if it has one', async () => {
      await db.saveSetlist(
        makeSetlist({
          id: 'plain',
          date: '2099-10-25',
          name: '',
          type: 'Church Service',
        })
      )
      await review(email())
      expect(text()).to.contain('Update Church Service')
      expect(text()).to.not.contain('()')
    })

    it('says the songs will be in the email’s order when that is not the setlist’s', async () => {
      await createSong(chart('Alpha Song', '111'), {})
      await createSong(chart('Bravo Song', '222', 'D'), {})
      const alpha = must((await db.getAllSongs()).find(song => song.title === 'Alpha Song'))
      const bravo = must((await db.getAllSongs()).find(song => song.title === 'Bravo Song'))
      await db.saveSetlist(
        makeSetlist({
          id: 'order',
          date: '2099-10-25',
          leaderId: (await addPerson('Leader One', 'one@example.com')).id,
          songs: [
            makeEntry({ order: 0, songId: bravo.id, songUuid: bravo.uuid, key: 'D' }),
            makeEntry({ order: 1, songId: alpha.id, songUuid: alpha.uuid, key: 'G' }),
          ],
        })
      )
      await review(
        email({
          songs: [
            makeImportedSong('Alpha Song', { ccli: '111' }),
            makeImportedSong('Bravo Song', { ccli: '222' }),
          ],
        })
      )
      expect(text()).to.contain('The songs are in the email’s order')
    })
  })
})
