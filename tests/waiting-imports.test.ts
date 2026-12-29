/**
 * The app's notice of setlists from email waiting to be made (src/js/import/waiting-imports.ts): a toast the first time
 * this device sees each, and the event the menu's dot and item follow.
 */
import { expect } from '@open-wc/testing'
import type { WaitingImport } from '../src/js/import/email-imports.ts'
import { WaitingImports, WaitingImportsEvent } from '../src/js/import/waiting-imports.ts'
import { suppressConsoleLogs, waitUntil } from './test-helpers.ts'

const { describe, it, beforeEach, afterEach } = window

suppressConsoleLogs()

const TOLD = 'chordless:email-imports-told'
const waiting = (id: string, name = 'Sunday'): WaitingImport => ({
  id,
  receivedAt: '2026-12-01T10:00:00.000Z',
  name,
  date: '2026-12-06',
  songs: 4,
})

describe('waiting-imports', () => {
  let held: WaitingImport[]
  let signedIn: boolean
  let failing: boolean
  let toasts: { message: string; action?: { label: string; run: () => void } }[]
  let went: string[]
  let path: string
  let clock: number
  let events: WaitingImport[][]
  const onEvent = (event: WaitingImportsEvent) => events.push(event.waiting)

  const make = () =>
    new WaitingImports({
      list: async () => {
        if (failing) throw new Error('offline')
        return held
      },
      signedIn: async () => signedIn,
      toast: (message, options) => toasts.push({ message, action: options?.action }),
      go: url => went.push(url),
      path: () => path,
      now: () => clock,
    })

  beforeEach(() => {
    held = []
    signedIn = true
    failing = false
    toasts = []
    went = []
    path = '/'
    clock = 1_000_000
    events = []
    localStorage.removeItem(TOLD)
    window.addEventListener(WaitingImportsEvent.type, onEvent)
  })
  afterEach(() => {
    window.removeEventListener(WaitingImportsEvent.type, onEvent)
    localStorage.removeItem(TOLD)
  })

  it('tells of a new one once, with a way to open it, and says what waits', async () => {
    const imports = make()
    held = [waiting('01ONE', 'Encounter')]
    await imports.look({ force: true })
    expect(imports.waiting.map(each => each.id)).to.deep.equal(['01ONE'])
    expect(events).to.have.length(1)
    expect(toasts.map(each => each.message)).to.deep.equal([
      'A setlist from your email is waiting: Encounter',
    ])
    toasts[0]?.action?.run()
    expect(went).to.deep.equal(['/import-setlist/01ONE'])

    // (the same again: no toast, and no event, as nothing changed)
    await imports.look({ force: true })
    expect(toasts).to.have.length(1)
    expect(events).to.have.length(1)
  })

  it('tells of several new at once in one toast, which opens the list', async () => {
    const imports = make()
    held = [waiting('01ONE', ''), waiting('01TWO')]
    await imports.look({ force: true })
    expect(toasts.map(each => each.message)).to.deep.equal([
      '2 setlists from your email are waiting',
    ])
    toasts[0]?.action?.run()
    expect(went).to.deep.equal(['/import-setlist'])
  })

  it('names one with no name as a setlist from an email', async () => {
    held = [waiting('01ONE', '')]
    await make().look({ force: true })
    expect(toasts[0]?.message).to.equal(
      'A setlist from your email is waiting: Setlist from an email'
    )
  })

  it('reads the page it is on from the address', async () => {
    held = [waiting('01ONE')]
    const told: string[] = []
    await new WaitingImports({
      list: async () => held,
      signedIn: async () => true,
      toast: message => told.push(message),
      now: () => clock,
    }).look({ force: true })
    // (the test runner's page is not the import page)
    expect(told).to.have.length(1)
  })

  it('says nothing on the page that shows them, but still counts them', async () => {
    const imports = make()
    path = '/import-setlist/01ONE'
    held = [waiting('01ONE')]
    await imports.look({ force: true })
    expect(toasts).to.have.length(0)
    expect(imports.waiting).to.have.length(1)
  })

  it('does not tell another page of what this device has told of already', async () => {
    held = [waiting('01ONE')]
    await make().look({ force: true })
    // (another start of the app)
    await make().look({ force: true })
    expect(toasts).to.have.length(1)
  })

  it('has none for nobody signed in, and keeps what it knew when the Worker cannot be asked', async () => {
    const imports = make()
    held = [waiting('01ONE')]
    await imports.look({ force: true })
    failing = true
    await imports.look({ force: true })
    expect(imports.waiting).to.have.length(1)
    failing = false
    signedIn = false
    await imports.look({ force: true })
    expect(imports.waiting).to.have.length(0)
  })

  it('looks at most once in a short while, unless forced, and once at a time', async () => {
    const imports = make()
    let asked = 0
    held = []
    const counting = new WaitingImports({
      list: async () => {
        asked++
        return held
      },
      signedIn: async () => true,
      toast: () => {},
      go: () => {},
      path: () => '/',
      now: () => clock,
    })
    await counting.look()
    await counting.look()
    expect(asked).to.equal(1)
    clock += 60_000
    await Promise.all([counting.look(), counting.look()])
    expect(asked).to.equal(2)
    await counting.look({ force: true })
    expect(asked).to.equal(3)
    expect(imports.waiting).to.deep.equal([])
  })

  it('drops one made or dismissed here at once', async () => {
    const imports = make()
    held = [waiting('01ONE'), waiting('01TWO')]
    await imports.look({ force: true })
    imports.gone('01ONE')
    expect(imports.waiting.map(each => each.id)).to.deep.equal(['01TWO'])
    expect(events.at(-1)?.map(each => each.id)).to.deep.equal(['01TWO'])
  })

  it('looks when started, when the app comes back into view, and when it goes online', async () => {
    let asked = 0
    const imports = new WaitingImports({
      list: async () => {
        asked++
        return []
      },
      signedIn: async () => true,
      toast: () => {},
      go: () => {},
      path: () => '/',
      now: () => clock,
    })
    imports.start(10)
    expect(asked).to.equal(0, 'not while the app is starting')
    await waitUntil(() => asked === 1, 'the first look')
    clock += 60_000
    document.dispatchEvent(new Event('visibilitychange'))
    await imports.look()
    expect(asked).to.equal(2)
    window.dispatchEvent(new Event('online'))
    await imports.look()
    expect(asked).to.equal(3)
  })

  it('tells again when the device cannot keep what it told of', async () => {
    localStorage.setItem(TOLD, '{not json')
    held = [waiting('01ONE')]
    await make().look({ force: true })
    expect(toasts).to.have.length(1)
    localStorage.setItem(TOLD, '"not a list"')
    const storage = Object.getPrototypeOf(localStorage) as Storage
    const { setItem } = storage
    storage.setItem = () => {
      throw new Error('blocked')
    }
    try {
      await make().look({ force: true })
      expect(toasts).to.have.length(2)
    } finally {
      storage.setItem = setItem
    }
  })
})
