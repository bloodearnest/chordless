/**
 * The speed test's page (src/components/app-speed-test.ts, docs/SPEED_TEST.md): the setlists to choose from, what it asks
 * the test to do, and what a test that came back found.
 */
import { expect, fixture, html } from '@open-wc/testing'
import { AppSpeedTest } from '../src/components/app-speed-test.ts'
import { appUpdate } from '../src/js/app/app-update.ts'
import type { Space } from '../src/js/data-types.ts'
import { ChordlessDB } from '../src/js/db.ts'
import { createSetlist } from '../src/js/setlist/new-setlist.ts'
import { setTelemetryPreference } from '../src/js/settings/preferences.ts'
import { withSpace } from '../src/js/spaces/all-spaces.ts'
import { getDefaultSpaceId, setDefaultSpaceId } from '../src/js/spaces/default-space.ts'
import { createSpace, deleteSpace, updateSpace } from '../src/js/spaces/space.ts'
import {
  type FinishedTest,
  runSpeedTest,
  type SpeedTestRequest,
  takeFinishedTest,
} from '../src/js/speed-test/setlist-run-app.ts'
import { deviceDetails } from '../src/js/telemetry/device.ts'
import { fakeSetlistPage } from './fake-setlist-page.ts'
import { suppressConsoleLogs, waitUntil } from './test-helpers.ts'
import '../src/components/app-speed-test.ts'

const { describe, it, beforeEach, afterEach } = window

suppressConsoleLogs()

describe('app-speed-test', () => {
  let before: string | null
  /** The default space, and another: a slow setlist could be in either */
  let home: Space
  let other: Space

  beforeEach(async () => {
    setTelemetryPreference(true)
    takeFinishedTest()
    before = getDefaultSpaceId()
    const tag = crypto.randomUUID().slice(0, 8)
    home = await createSpace(`Home ${tag}`)
    // (a Team, as most of a church's setlists are in)
    other = await updateSpace((await createSpace(`Other ${tag}`)).id, {
      team: { id: `team-${tag}`, role: 'reader' },
    })
    setDefaultSpaceId(home.id)
  })

  afterEach(async () => {
    await deleteSpace(home.id)
    await deleteSpace(other.id)
    setDefaultSpaceId(before)
  })

  async function addSetlists(
    space: Space,
    ...setlists: { date: string; name: string }[]
  ): Promise<void> {
    await withSpace(space.id, async db => {
      for (const setlist of setlists) await db.saveSetlist(createSetlist(setlist))
    })
  }

  /** The page, with a test that stays on it: what it was asked for is noted */
  async function open(): Promise<{ element: AppSpeedTest; asked: SpeedTestRequest[] }> {
    const asked: SpeedTestRequest[] = []
    const element = await fixture<AppSpeedTest>(html`<app-speed-test></app-speed-test>`)
    element.runTest = async request => {
      asked.push(request)
      return { report: '', outcome: null, sent: false, failure: null }
    }
    await waitUntil(() => element._setlists !== null, 'the setlists were not read')
    await element.updateComplete
    return { element, asked }
  }

  const part = (element: AppSpeedTest, selector: string) =>
    element.shadowRoot?.querySelector<HTMLElement>(selector) ?? null
  const buttons = (element: AppSpeedTest) => [
    ...(element.shadowRoot?.querySelectorAll<HTMLButtonElement>('#speed-test-setlists button') ??
      []),
  ]

  /** A test that has run and come back: what it leaves for the page */
  async function cameBack(): Promise<FinishedTest> {
    const setlist = fakeSetlistPage(1)
    return runSpeedTest(
      {
        setlistId: 'set-1',
        lowPower: 'unknown',
        note: '',
        info: {
          supportId: '6144007e',
          version: 'v1',
          device: deviceDetails(),
          online: true,
          userAgent: 'test',
        },
        passes: 1,
        maxScrollMs: 40,
      },
      {
        here: () => '/speed-test',
        go: url => {
          if (url.endsWith('/song/0')) setlist.page.open(0)
        },
        root: () => setlist.root,
      }
    )
  }

  it('says what it does and what is sent, and lists the setlists of the space, newest first', async () => {
    await addSetlists(
      home,
      { date: '2026-11-01', name: 'Older' },
      { date: '2026-12-06', name: 'Newest' },
      { date: '2026-11-22', name: 'Middle' }
    )
    const { element } = await open()
    expect(part(element, '#speed-test-private')?.textContent).to.contain(
      "the timings are sent to us with the app's anonymous usage reports"
    )
    expect(part(element, '#speed-test-private a')?.getAttribute('href')).to.equal('/privacy.html')
    expect(part(element, '#speed-test-low-power')).to.not.equal(null)
    expect(part(element, '#speed-test-note')).to.not.equal(null)
    // (by their titles, as the app gives them: the date, then the name)
    expect(
      buttons(element).map(button => button.textContent?.trim().split(' - ').at(-1))
    ).to.deep.equal(['Newest', 'Middle', 'Older'])
    expect(part(element, '#speed-test-report')).to.equal(null)
  })

  it('offers each space, starting on the default, and the setlists of the one chosen', async () => {
    await addSetlists(home, { date: '2026-12-06', name: 'At home' })
    await addSetlists(other, { date: '2026-12-13', name: 'Elsewhere' })
    const { element } = await open()
    const select = part(element, '#speed-test-space') as HTMLSelectElement
    expect(select.value).to.equal(home.id)
    const offered = [...select.options].map(option => option.value)
    expect(offered[0]).to.equal(home.id)
    expect(offered).to.include(other.id)
    // (a Team is said to be one, as the imports say it)
    const named = (id: string) =>
      [...select.options].find(option => option.value === id)?.textContent?.trim()
    expect(named(home.id)).to.equal(home.name)
    expect(named(other.id)).to.equal(`${other.name} (Team)`)
    expect(buttons(element).map(button => button.textContent)).to.satisfy((titles: string[]) =>
      titles.some(title => title.includes('At home'))
    )
    select.value = other.id
    select.dispatchEvent(new Event('change'))
    await waitUntil(() =>
      buttons(element).some(button => button.textContent?.includes('Elsewhere'))
    )
    expect(buttons(element).some(button => button.textContent?.includes('At home'))).to.equal(false)
  })

  it('shows only the setlists of the space chosen last, when the first is still being read', async () => {
    await addSetlists(home, { date: '2026-12-06', name: 'At home' })
    await addSetlists(other, { date: '2026-12-13', name: 'Elsewhere' })
    const { element } = await open()
    const first = element._choose(home.id)
    const last = element._choose(other.id)
    await Promise.all([first, last])
    await element.updateComplete
    expect(element._spaceId).to.equal(other.id)
    expect(element._setlists?.map(setlist => setlist.name)).to.deep.equal(['Elsewhere'])
  })

  it('says when the space has no setlists to test with', async () => {
    const { element } = await open()
    expect(part(element, '#speed-test-no-setlists')?.textContent).to.contain('no setlists here')
  })

  it('offers no setlists on a device with no space', async () => {
    const { element } = await open()
    await element._loadSpaces([])
    expect(element._spaces).to.deep.equal([])
    expect(element._setlists).to.deep.equal([])
  })

  it('offers none when the setlists cannot be read', async () => {
    const real = ChordlessDB.prototype.getAllSetlists
    ChordlessDB.prototype.getAllSetlists = async () => {
      throw new Error('no database')
    }
    try {
      const { element } = await open()
      expect(part(element, '#speed-test-no-setlists')).to.not.equal(null)
    } finally {
      ChordlessDB.prototype.getAllSetlists = real
    }
  })

  it('runs the test on the setlist chosen, with what the person said, and not twice', async () => {
    await addSetlists(home, { date: '2026-12-06', name: 'Sunday' })
    const { element, asked } = await open()
    const select = part(element, '#speed-test-low-power') as HTMLSelectElement
    select.value = 'on'
    select.dispatchEvent(new Event('change'))
    const note = part(element, '#speed-test-note') as HTMLTextAreaElement
    note.value = 'the battery is low'
    note.dispatchEvent(new Event('input'))
    element.passes = 1
    element.maxScrollMs = 40
    buttons(element)[0]?.click()
    await element.updateComplete
    expect(asked).to.have.length(1)
    const [request] = asked
    expect(request).to.include({
      lowPower: 'on',
      note: 'the battery is low',
      passes: 1,
      maxScrollMs: 40,
    })
    expect(request?.setlistId).to.be.a('string')
    expect(request?.info.supportId).to.match(/^[0-9a-f]{8}$/)
    // (the setlist is being opened: nothing more is started meanwhile)
    expect(buttons(element)[0]?.disabled).to.equal(true)
  })

  it('shows what a test that came back here found, once', async function () {
    this.timeout(20000)
    await cameBack()
    const { element } = await open()
    const report = part(element, '#speed-test-report')?.textContent ?? ''
    expect(report).to.contain('Chordless speed test (report version 3)')
    expect(report).to.contain('A setlist of 1 songs')
    expect(part(element, '#speed-test-sent')?.textContent).to.contain('were sent to us')
    const link = new URL((part(element, '#speed-test-send') as HTMLAnchorElement).href)
    expect(link.searchParams.get('body')).to.contain('Chordless speed test')
    // (and it is gone once shown: the page opened again offers to start)
    const again = await open()
    expect(part(again.element, '#speed-test-report')).to.equal(null)
  })

  it('says nothing was sent while usage reports are off', async function () {
    this.timeout(20000)
    setTelemetryPreference(false)
    await cameBack()
    const { element } = await open()
    expect(part(element, '#speed-test-sent')?.textContent).to.contain('Usage reports are off')
    expect(part(element, '#speed-test-private')?.textContent).to.contain(
      'nothing is sent from here'
    )
  })

  it('says why, when the test could not run', async () => {
    // (a setlist page that never comes)
    await runSpeedTest(
      {
        setlistId: 'set-1',
        lowPower: 'unknown',
        note: '',
        info: { supportId: 'x', version: '', device: deviceDetails(), online: true, userAgent: '' },
        timeoutMs: 30,
      },
      { here: () => '/speed-test', go: () => {}, root: () => null }
    )
    const { element } = await open()
    expect(part(element, '#speed-test-failed')?.textContent).to.contain('could not finish')
    expect(part(element, '#speed-test-report')).to.equal(null)
  })

  it('copies the report, and is still usable when the browser will not copy', async function () {
    this.timeout(20000)
    AppSpeedTest.copiedMs = 20
    const written: string[] = []
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: async (text: string) => written.push(text) },
    })
    try {
      const finished = await cameBack()
      const { element } = await open()
      part(element, '#speed-test-copy')?.click()
      await waitUntil(() => written.length === 1)
      expect(written[0]).to.equal(finished.report)
      await element.updateComplete
      expect(part(element, '#speed-test-copy')?.textContent).to.contain('Copied')
      await waitUntil(() => !part(element, '#speed-test-copy')?.textContent?.includes('Copied'))

      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: {
          writeText: async () => {
            throw new Error('denied')
          },
        },
      })
      part(element, '#speed-test-copy')?.click()
      await element.updateComplete
      expect(part(element, '#speed-test-copy')?.textContent).to.contain('Copy the results')
    } finally {
      AppSpeedTest.copiedMs = 2000
      Reflect.deleteProperty(navigator, 'clipboard')
    }
  })

  it('gives the version that is running, and none when the worker cannot say', async () => {
    const real = appUpdate.runningVersion
    try {
      appUpdate.runningVersion = async () => ({ version: 'abc123', released: '' })
      const known = await open()
      await waitUntil(() => known.element._version === 'abc123')
      appUpdate.runningVersion = async () => null
      const none = await open()
      await new Promise(resolve => setTimeout(resolve, 0))
      expect(none.element._version).to.equal('')
      appUpdate.runningVersion = async () => {
        throw new Error('no worker')
      }
      const failing = await open()
      await new Promise(resolve => setTimeout(resolve, 0))
      expect(failing.element._version).to.equal('')
    } finally {
      appUpdate.runningVersion = real
    }
  })
})
