/**
 * Pad sets on a device, through the device's own code (`src/js/pad-set-service.ts`: the list of sets, the set chosen, each
 * key's audio fetched and kept in the Cache API) and the page's client (`src/js/storage/library-pads.ts`), against an
 * in-memory library that follows the Worker's rules (`tests/pad-server-fake.ts`, checked against the Worker by
 * `tests/pad-server-contract.node.test.ts`). Other devices, as an admin, publish whole sets, replace them, or start an
 * upload and never finish it; this device lists the sets, chooses one, plays keys (some reads fail) and is loaded again.
 *
 * What must hold, whatever happens:
 * - a key plays that key's audio, of the set chosen, as it was published at some time;
 * - the audio the device holds for the set chosen is all of one publication: never some keys of an old version of the set
 *   and some of a new one (a pad that changes sound from one song to the next, mid-service);
 * - once the device has listed the sets again (as a page loaded again does), every key it plays is of the set as it is
 *   published now.
 *
 * Seeded; `?runs=` and `?seed=` on the test page look further.
 */
import { expect } from '@open-wc/testing'
import fc from 'fast-check'
import { PAD_FILE_KEYS } from '../src/js/pad-keys.ts'
import {
  ensurePadKeyCached,
  getActivePadSet,
  getPadCacheUrl,
  listPadSets,
  selectPadSet,
  setPadSources,
  uploadPadSet,
} from '../src/js/pad-set-service.ts'
import { LibraryPads } from '../src/js/storage/library-pads.ts'
import type { WorkerConnection } from '../src/js/worker-call.ts'
import { FakePads } from './pad-server-fake.ts'
import { buildZip } from './zip.ts'

const { describe, it, afterEach } = window

const page = new URLSearchParams(window.location.search)
const params = {
  numRuns: Number(page.get('runs') ?? 40),
  seed: Number(page.get('seed') ?? 20261213),
}

const LIBRARY = 'lib'
const NAMES = ['Warm', 'Bright']
const KEYS = PAD_FILE_KEYS.slice(0, 4)
const PAD_CACHE = 'padsets-cache-v1'

type Action =
  | { do: 'publish'; name: string }
  | { do: 'half-upload'; name: string; keys: number }
  | { do: 'list' }
  | { do: 'reload' }
  | { do: 'select'; which: number }
  | { do: 'play'; key: string; fails: boolean }
  /** This device uploads a whole set; `raced`: another device publishes the same set while it does */
  | { do: 'upload'; name: string; raced: boolean }

const actionArb: fc.Arbitrary<Action> = fc.oneof(
  {
    weight: 3,
    arbitrary: fc.record({ do: fc.constant('publish' as const), name: fc.constantFrom(...NAMES) }),
  },
  { weight: 1, arbitrary: fc.record({ do: fc.constant('half-upload' as const), name: fc.constantFrom(...NAMES), keys: fc.integer({ min: 1, max: 5 }) }) }, // biome-ignore format: one line
  { weight: 2, arbitrary: fc.record({ do: fc.constant('list' as const) }) },
  { weight: 1, arbitrary: fc.record({ do: fc.constant('reload' as const) }) },
  { weight: 2, arbitrary: fc.record({ do: fc.constant('select' as const), which: fc.nat(3) }) },
  { weight: 2, arbitrary: fc.record({ do: fc.constant('upload' as const), name: fc.constantFrom(...NAMES), raced: fc.boolean() }) }, // biome-ignore format: one line
  { weight: 6, arbitrary: fc.record({ do: fc.constant('play' as const), key: fc.constantFrom(...KEYS), fails: fc.constantFrom(false, false, true) }) } // biome-ignore format: one line
)

/** A publication's audio for a key: which set, which publication of it, which key (so what is played says what it is) */
const audioOf = (name: string, publication: number, key: string) =>
  new TextEncoder().encode(`${name}#${publication}:${key}`) as Uint8Array<ArrayBuffer>
const readAudio = (text: string) => {
  const [, name, publication, key] = /^(.+)#(\d+):(.+)$/.exec(text) as RegExpExecArray
  return { name: name as string, publication: Number(publication), key: key as string }
}

/** The world: the library, the device's connection to it (which can fail), and what has been published */
class World {
  readonly fake = new FakePads()
  /** Each set's publications, by name: the last is what the library has now */
  readonly published = new Map<string, number>()
  /** The publication of each set the device last listed */
  listedAt = new Map<string, number>()
  failing = false
  #publications = 0

  device(): WorkerConnection {
    const connection = this.fake.connection('admin')
    return {
      ...connection,
      fetch: async (input, init) => {
        if (this.failing) throw new TypeError('Failed to fetch')
        return connection.fetch(input, init)
      },
    }
  }

  /** Another device, publishing a whole set */
  async publish(name: string) {
    const publication = ++this.#publications
    const files = new Map(PAD_FILE_KEYS.map(key => [key, audioOf(name, publication, key)]))
    await new LibraryPads(this.fake.connection('admin'), { library: LIBRARY }).replaceSet(
      name,
      files
    )
    this.published.set(name, publication)
  }

  /** This device's own upload of a whole set (`uploadPadSet`), from a zip as a pad maker gives one */
  async upload(name: string, raced: boolean): Promise<{ done: boolean; publication: number }> {
    const publication = ++this.#publications
    const zip = await buildZip(
      PAD_FILE_KEYS.map(key => ({
        name: `Pads/${name} - ${key}.mp3`,
        data: audioOf(name, publication, key),
      })),
      `${name}.zip`
    )
    if (raced) this.fake.beforePublish = () => this.publish(name)
    try {
      await uploadPadSet(zip, name, undefined, 'space')
      this.published.set(name, publication)
      return { done: true, publication }
    } catch {
      // (another device published the set first: the person is told, and uploads again)
      return { done: false, publication }
    } finally {
      this.fake.beforePublish = null
    }
  }

  /** Another device, staging some keys of a new version and never publishing it (its page was closed) */
  async halfUpload(name: string, keys: number) {
    const publication = ++this.#publications
    const connection = this.fake.connection('admin')
    for (const key of PAD_FILE_KEYS.slice(0, keys))
      await connection.fetch(`https://example.test/api/libraries/${LIBRARY}/pads/stage`, {
        method: 'POST',
        headers: { 'Content-Type': 'audio/mpeg' },
        body: audioOf(name, publication, key),
      })
  }
}

/** Start a device afresh: no set chosen, nothing kept of any, and the library's pads its only place for them */
async function freshDevice(world: World) {
  localStorage.removeItem('padset-selection')
  localStorage.removeItem('padset-cache-state')
  await caches.delete(PAD_CACHE)
  setPadSources([
    {
      spaceId: 'space',
      name: 'Pads',
      team: false,
      storage: new LibraryPads(world.device(), { library: LIBRARY }),
    },
  ])
}

/** The audio the device holds for a key of a set, as it would play it, or null */
async function held(setId: string, key: string): Promise<string | null> {
  const response = await (await caches.open(PAD_CACHE)).match(
    new Request(getPadCacheUrl(setId, key))
  )
  return response ? response.text() : null
}

async function step(world: World, action: Action) {
  if (action.do === 'publish') return world.publish(action.name)
  if (action.do === 'half-upload') return world.halfUpload(action.name, action.keys)
  if (action.do === 'upload') {
    const { done, publication } = await world.upload(action.name, action.raced)
    // (an upload that another device beat publishes none of its own audio: the library holds the other's)
    const held = world.fake.sets.find(set => set.name === action.name)?.files.A?.hash
    const text = held ? new TextDecoder().decode(world.fake.blobs.get(held)) : ''
    expect(text.startsWith(`${action.name}#${publication}:`), 'what the library holds').to.equal(
      done
    )
    // (what this device uploaded is the set as it knows it, as if it had listed it: what it plays of it must be that)
    if (done) world.listedAt.set(action.name, publication)
    return
  }
  if (action.do === 'list' || action.do === 'reload') {
    // (a page loaded again keeps what is stored and lists the sets again, with nothing of the list kept in memory)
    if (action.do === 'reload') setPadSources([{ spaceId: 'space', name: 'Pads', team: false, storage: new LibraryPads(world.device(), { library: LIBRARY }) }]) // biome-ignore format: one line
    await listPadSets(true)
    world.listedAt = new Map(world.published)
    return
  }
  if (action.do === 'select') {
    const sets = await listPadSets()
    const set = sets[action.which % Math.max(1, sets.length)]
    if (set) await selectPadSet(set.id)
    return
  }
  const active = getActivePadSet()
  if (!active) return
  world.failing = action.fails
  try {
    await ensurePadKeyCached(active, action.key)
  } catch {
    // (a read that failed: the key is not played, and is tried again another time)
  } finally {
    world.failing = false
  }
}

/** Check what must hold after each step */
async function check(world: World, trail: string) {
  const active = getActivePadSet()
  if (!active) return
  const played: { name: string; publication: number; key: string }[] = []
  for (const key of PAD_FILE_KEYS) {
    const text = await held(active.id, key)
    if (text === null) continue
    const audio = readAudio(text)
    expect(audio.key, `${trail}: the audio of ${key}`).to.equal(key)
    expect(audio.name, `${trail}: the set of ${key}`).to.equal(active.name)
    played.push(audio)
  }
  const publications = new Set(played.map(audio => audio.publication))
  expect(
    [...publications],
    `${trail}: the audio held for ${active.name} is of one publication`
  ).to.have.length.at.most(1)
  const listed = world.listedAt.get(active.name)
  if (listed !== undefined && listed === world.published.get(active.name))
    for (const audio of played)
      expect(
        audio.publication,
        `${trail}: after listing again, ${audio.key} is of the set as it is now`
      ).to.equal(listed)
}

describe('pad sets on a device, as other devices publish them', () => {
  afterEach(() => setPadSources(null))

  it('play a key of one publication of the set chosen, and the newest once listed again', async function () {
    this.timeout(120000)
    await fc.assert(
      fc.asyncProperty(fc.array(actionArb, { minLength: 1, maxLength: 16 }), async actions => {
        const world = new World()
        await world.publish('Warm')
        await freshDevice(world)
        // (a device that plays pads has a set chosen: it starts with one)
        await step(world, { do: 'list' })
        await step(world, { do: 'select', which: 0 })
        const done: string[] = []
        for (const action of actions) {
          await step(world, action)
          done.push(JSON.stringify(action))
          await check(world, done.join(' → '))
        }
      }),
      params
    )
  })

  it('holds no key of an old version of the set chosen beside one of the new, nor after listing again', async () => {
    // (found by the property above: a key kept from before the set was replaced elsewhere, and the next key read new)
    const world = new World()
    await world.publish('Warm')
    await freshDevice(world)
    for (const action of [
      { do: 'list' },
      { do: 'select', which: 0 },
      { do: 'play', key: 'A', fails: false },
      { do: 'publish', name: 'Warm' },
      { do: 'play', key: 'A#', fails: false },
    ] as Action[])
      await step(world, action)
    await check(world, 'A, then Warm replaced, then A#')
  })
})
