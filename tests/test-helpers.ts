import { waitUntil as waitUntilOpenWc } from '@open-wc/testing'

const { beforeEach, afterEach } = window

/**
 * Wait for a condition. The library's own default is one second, which a page that saves to IndexedDB, fetches and then draws
 * outlasts when the machine is busy (a full run, or other work beside it): a wait for a condition only costs the time it takes
 * to be true, and fails after this. A test may give a longer limit; a shorter one is raised to this.
 */
export const waitUntil: typeof waitUntilOpenWc = (predicate, message, options) =>
  waitUntilOpenWc(predicate, message, {
    ...options,
    timeout: Math.max(options?.timeout ?? 0, 8000),
  })

/** Options for accessibility checks: expect(element).to.be.accessible(A11Y) */
export const A11Y = { ignoredRules: [] }

export function suppressConsoleLogs() {
  let originalLog
  let originalWarn
  let buffered

  beforeEach(() => {
    buffered = []
    originalLog = console.log
    originalWarn = console.warn
    console.log = (...args) => buffered.push({ type: 'log', args })
    console.warn = (...args) => buffered.push({ type: 'warn', args })
  })

  afterEach(function () {
    console.log = originalLog
    console.warn = originalWarn
    if (this.currentTest?.state === 'failed' && buffered?.length) {
      buffered.forEach(entry => {
        if (entry.type === 'log') {
          originalLog(...entry.args)
        } else {
          console[entry.type](...entry.args)
        }
      })
    }
  })
}

/**
 * Wait ms (0 lets queued tasks and promise callbacks run). For a fake's own delay (a slow load):
 * what a test waits for is waited for with `waitUntil`, and what must not happen with `nothingFor`.
 */
export const wait = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms))

export const settle = () => wait(0)

/** Let the clock move on, so what is saved next has a later time than what was saved before */
export const nextTimestamp = () => wait(5)

/**
 * Time for what should not happen to have happened, if it were going to: a test that something
 * does not happen can only give it a while and look. Anything that should happen is waited for
 * with `waitUntil` (docs/TESTING.md), never with this.
 */
export const nothingFor = (ms = 100) => wait(ms)

/** A unique name, so tests sharing the browser's IndexedDB do not meet each other's data */
export const uniqueName = () => crypto.randomUUID()

/**
 * Set up independent devices together. If one fails, wait for the others before the model's
 * finally block closes their connections and deletes their local IndexedDB databases.
 */
export async function prepareDevices<T>(devices: T[], prepare: (device: T) => Promise<void>) {
  const results = await Promise.allSettled(devices.map(device => prepare(device)))
  for (const result of results) {
    if (result.status === 'rejected') throw result.reason
  }
}

/** Delete an IndexedDB database, without waiting on connections left open */
export const deleteDatabase = (name: string) =>
  new Promise<void>(resolve => {
    const request = indexedDB.deleteDatabase(name)
    request.onsuccess = request.onerror = request.onblocked = () => resolve()
  })

/** The space the sync tests run in */
export const TEST_SPACE = { name: 'Test Church', id: 'org-test-church' }

/**
 * Fake setInterval/setTimeout (and their clears) that only move when the test says so, for code
 * that fades or waits in real time. `await clock.tick(ms)` runs every timer that falls due in
 * the next ms, in order, letting promises settle between them; `tick(0)` lets what is queued now
 * run (a `wait` or `settle` would never end while these are in). With `date`, `Date.now()` moves
 * with the clock too, for code that measures how long something took. Call `uninstall()` when
 * done (Mocha keeps its own references, so it is not affected while installed).
 */
export function installFakeTimers({ date = false }: { date?: boolean } = {}) {
  const real = {
    setInterval: window.setInterval,
    setTimeout: window.setTimeout,
    clearInterval: window.clearInterval,
    clearTimeout: window.clearTimeout,
  }
  const realNow = Date.now
  const startedAt = realNow()
  type Timer = { at: number; every: number | null; callback: () => void }
  const timers = new Map<number, Timer>()
  let now = 0
  let nextId = 1

  const add = (callback: () => void, ms = 0, every: boolean) => {
    const id = nextId++
    timers.set(id, { at: now + ms, every: every ? Math.max(ms, 1) : null, callback })
    return id
  }
  const fake = window as unknown as Record<string, unknown>
  fake.setTimeout = (callback: () => void, ms?: number) => add(callback, ms, false)
  fake.setInterval = (callback: () => void, ms?: number) => add(callback, ms, true)
  fake.clearTimeout = fake.clearInterval = (id: number) => {
    timers.delete(id)
  }
  if (date) Date.now = () => startedAt + now

  const settlePromises = async () => {
    for (let i = 0; i < 10; i++) await Promise.resolve()
  }

  return {
    /** How many timers are waiting to fire */
    get pending() {
      return timers.size
    },
    async tick(ms: number) {
      const end = now + ms
      await settlePromises()
      for (;;) {
        let due: [number, Timer] | null = null
        for (const entry of timers) {
          if (entry[1].at <= end && (!due || entry[1].at < due[1].at)) due = entry
        }
        if (!due) break
        const [id, timer] = due
        now = timer.at
        if (timer.every === null) timers.delete(id)
        else timer.at += timer.every
        timer.callback()
        await settlePromises()
      }
      now = end
    },
    uninstall() {
      Object.assign(window, real)
      Date.now = realNow
    },
  }
}

/** The toast showing now (js/toast.ts), or null */
export function shownToast() {
  const element = document.querySelector('app-toast')
  if (!element?.isOpen) return null
  return {
    message: element._message,
    kind: element._kind,
    details: element._details,
    action: element._action,
  }
}

/** Take the toast away, so the next test starts without one (call it in afterEach) */
export function clearToasts() {
  document.querySelector('app-toast')?.remove()
}

/**
 * Wait for what a sign-in leaves running in the background (the page looks for the teams the person is
 * in, and asks for a name, with requests of their own). A test that counts requests would otherwise be
 * given those of the test before it, on a runner slow enough for them to come late. Call it where the
 * test file puts its stubs back, and before counting what a sign-in asked for.
 */
export async function settleSignIn(): Promise<void> {
  const { signInFollowUpsDone } = await import('../src/js/account/google-auth.ts')
  await signInFollowUpsDone()
}
