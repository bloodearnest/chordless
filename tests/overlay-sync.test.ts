import { expect } from '@open-wc/testing'
import type { SharedChartCue } from '../src/js/data-types.ts'
import { ChordlessDB } from '../src/js/db.ts'
import { SetlistStateTakenEvent } from '../src/js/setlist/local-state.ts'
import { syncOverlays } from '../src/js/sync/overlay-sync.ts'
import { sha256Hex } from '../src/js/utils/bytes.ts'
import { makeEntry, makeSetlist, makeSong } from './builders.ts'
import { deleteDatabase } from './test-helpers.ts'

const { describe, it, afterEach } = window

/** What the server keeps: the Worker's rules in a few lines (one document, a version to write from), enough to test the other side of them */
class Server {
  version = 0
  body = {
    settings: {} as Record<string, string | null>,
    setlists: {} as Record<string, unknown>,
    songs: {} as Record<string, unknown>,
  }
  calls: string[] = []
  /** Writes that another device gets in first: each makes the next write find a newer version */
  interfere = 0
  fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input))
    this.calls.push(`${init?.method ?? 'GET'} ${url.pathname}`)
    if (init?.method === 'PUT') {
      const sent = JSON.parse(String(init.body)) as { baseVersion: number; body: Server['body'] }
      if (this.interfere > 0) {
        this.interfere--
        this.version++
      }
      if (sent.baseVersion !== this.version)
        return Response.json(
          { error: 'The overlays changed', current: { version: this.version, body: this.body } },
          { status: 409 }
        )
      this.version++
      this.body = sent.body
      return Response.json({ version: this.version })
    }
    return Response.json({ version: this.version, body: this.body })
  }) as typeof fetch
  /** Set an item as another device would have */
  set(key: 'setlists' | 'songs', id: string, value: unknown) {
    this.body[key][id] = value
    this.version++
  }
}

class Keys {
  map = new Map<string, string>()
  getItem = (key: string) => this.map.get(key) ?? null
  setItem = (key: string, value: string) => void this.map.set(key, value)
  removeItem = (key: string) => void this.map.delete(key)
}

const handles: ChordlessDB[] = []
afterEach(async () => {
  for (const db of handles.splice(0)) {
    db.db?.close()
    await deleteDatabase(db.dbName)
  }
})

/** A device: its own database and browser storage, on the same server */
async function device(server: Server, only?: 'setlists') {
  const db = new ChordlessDB(`test-overlay-${crypto.randomUUID()}`)
  await db.init()
  handles.push(db)
  const storage = new Keys()
  await db.saveSong(makeSong({ uuid: 'uuid-song', id: 'title-song' }))
  await db.saveSetlist(makeSetlist({ id: 'set', songs: [makeEntry({ songUuid: 'uuid-song' })] }))
  const sync = () =>
    syncOverlays({
      db,
      storage,
      connection: { origin: 'https://chordless.test', fetch: server.fetch },
      only,
    })
  return { db, storage, sync }
}

describe('syncing what a person keeps for themselves', () => {
  it('sends a setlist’s state, a song’s settings and the person’s own settings, and nothing the device keeps for itself, nor a capo kept for a song', async () => {
    const server = new Server()
    const one = await device(server)
    one.storage.setItem('state-set', JSON.stringify({ capo: 2, cues: ['a'] }))
    one.storage.setItem(
      `song-prefs-${one.db.spaceId}`,
      JSON.stringify({ 'title-song': { capo: 3, padSetId: 'SET1' }, 'title-gone': { capo: 1 } })
    )
    one.storage.setItem('musician_type', 'guitarist')
    one.storage.setItem('use-nashville', '1')
    one.storage.setItem('lead-sheet-real-book', '0')
    one.storage.setItem('theme', 'dark')
    one.storage.setItem('font_lyrics', 'serif')
    // (the setlist, the song and each of the three settings: a setting is an item of its own)
    expect(await one.sync()).to.deep.equal({ sent: 5, taken: 0 })
    expect(server.body).to.deep.equal({
      settings: { musician_type: 'guitarist', 'use-nashville': '1', 'lead-sheet-real-book': '0' },
      setlists: { set: { state: { capo: 2, cues: ['a'] } } },
      songs: { 'uuid-song': { padSetId: 'SET1' } },
    })
    expect(server.calls).to.deep.equal([
      'GET /api/v2/account/overlays',
      'PUT /api/v2/account/overlays',
    ])
  })

  it('drops how a song’s sections were shown, once saved from the library, from the device and the account', async () => {
    const server = new Server()
    const sectionDefaults = { 0: { hideMode: 'hide', isCollapsed: false, isHidden: true } }
    server.body = {
      settings: {},
      setlists: {},
      songs: { 'uuid-song': { sectionDefaults, padSetId: 'SET1' } },
    } as typeof server.body
    const one = await device(server)
    const key = `song-prefs-${one.db.spaceId}`
    one.storage.setItem(
      key,
      JSON.stringify({ 'title-song': { sectionDefaults, padSetId: 'SET1' } })
    )
    await one.sync()
    one.storage.setItem('pitch', 'Bb')
    await one.sync()
    expect(server.body.songs).to.deep.equal({ 'uuid-song': { padSetId: 'SET1' } })
  })

  it('sends nothing again when nothing changed, and only what did when something has', async () => {
    const server = new Server()
    const one = await device(server)
    one.storage.setItem('state-set', JSON.stringify({ capo: 2 }))
    one.storage.setItem('pitch', 'Bb')
    await one.sync()
    server.calls.length = 0
    expect(await one.sync()).to.deep.equal({ sent: 0, taken: 0 })
    expect(server.calls).to.deep.equal(['GET /api/v2/account/overlays'])
    one.storage.setItem('state-set', JSON.stringify({ capo: 4 }))
    expect(await one.sync()).to.deep.equal({ sent: 1, taken: 0 })
    expect(server.body.setlists).to.deep.equal({ set: { state: { capo: 4 } } })
    expect(server.body.settings).to.deep.equal({ pitch: 'Bb' })
  })

  it('takes what another device changed, onto a device that has the setlist and song', async () => {
    const server = new Server()
    const one = await device(server)
    one.storage.setItem('state-set', JSON.stringify({ capo: 2 }))
    one.storage.setItem('tuning', '-1')
    one.storage.setItem(
      `song-prefs-${one.db.spaceId}`,
      JSON.stringify({ 'title-song': { padSetId: 'P5' } })
    )
    await one.sync()
    const two = await device(server)
    expect(await two.sync()).to.deep.equal({ sent: 0, taken: 3 })
    expect(JSON.parse(two.storage.getItem('state-set') ?? '')).to.deep.equal({ capo: 2 })
    expect(two.storage.getItem('tuning')).to.equal('-1')
    expect(JSON.parse(two.storage.getItem(`song-prefs-${two.db.spaceId}`) ?? '')).to.deep.equal({
      'title-song': { padSetId: 'P5' },
    })
    // and a later change by the first arrives at the second
    one.storage.setItem('state-set', JSON.stringify({ capo: 7 }))
    await one.sync()
    expect(await two.sync()).to.deep.equal({ sent: 0, taken: 1 })
    expect(JSON.parse(two.storage.getItem('state-set') ?? '')).to.deep.equal({ capo: 7 })
  })

  it('takes a deletion from another device: a setlist’s state, a song’s choices and a setting go here too', async () => {
    const server = new Server()
    const one = await device(server)
    const prefs = `song-prefs-${one.db.spaceId}`
    one.storage.setItem('state-set', JSON.stringify({ capo: 2 }))
    one.storage.setItem('tuning', '-1')
    one.storage.setItem(prefs, JSON.stringify({ 'title-song': { padSetId: 'P5' } }))
    await one.sync()
    const two = await device(server)
    await two.sync()
    one.storage.removeItem('state-set')
    one.storage.removeItem('tuning')
    one.storage.setItem(prefs, JSON.stringify({}))
    expect(await one.sync()).to.deep.equal({ sent: 3, taken: 0 })
    // (said in the document, so that the other device deletes them rather than sending them again)
    expect(server.body.settings.tuning).to.equal(null)
    expect(await two.sync()).to.deep.equal({ sent: 0, taken: 3 })
    expect(two.storage.getItem('state-set')).to.equal(null)
    expect(two.storage.getItem('tuning')).to.equal(null)
    expect(JSON.parse(two.storage.getItem(`song-prefs-${two.db.spaceId}`) ?? '')).to.deep.equal({})
    expect(await two.sync()).to.deep.equal({ sent: 0, taken: 0 })
  })

  it('preserves a newer setting across repeated syncs and writes of known settings', async () => {
    const server = new Server()
    const one = await device(server)
    server.body.settings = { future: 'on', removed: null }
    await one.sync()
    one.storage.setItem('pitch', 'Bb')
    await one.sync()
    expect(server.body.settings).to.deep.equal({ future: 'on', removed: null, pitch: 'Bb' })
    expect(one.storage.getItem('future')).to.equal(null)
    server.body.settings.future = null
    server.version++
    expect(await one.sync()).to.deep.equal({ sent: 0, taken: 0 })
    expect(one.storage.getItem('future')).to.equal(null)
  })

  it('takes a newly understood setting despite an older build recording an empty hash', async () => {
    const server = new Server()
    const one = await device(server)
    one.storage.setItem(`overlay-sync-${one.db.spaceId}`, JSON.stringify({ 'setting:pitch': '' }))
    server.body.settings = { pitch: 'Bb' }
    await one.sync()
    expect(server.body.settings.pitch).to.equal('Bb')
    expect(one.storage.getItem('pitch')).to.equal('Bb')
  })

  it('takes the songs a person added for themselves, and puts them back after the shared ones', async () => {
    const server = new Server()
    const one = await device(server)
    const mine = makeEntry({ songUuid: 'uuid-mine', local: true, order: 1 })
    const setlist = must(await one.db.getSetlist('set'))
    await one.db.saveSetlist({ ...setlist, songs: [...setlist.songs, mine] })
    await one.sync()
    expect(((server.body.setlists.set ?? {}) as { local?: unknown[] }).local).to.have.length(1)
    const two = await device(server)
    await two.sync()
    const taken = must(await two.db.getSetlist('set'))
    expect(taken.songs.map(each => [each.songUuid, each.local ?? false])).to.deep.equal([
      ['uuid-song', false],
      ['uuid-mine', true],
    ])
  })

  it('sends the cues on a song a person added as it is kept, and sends nothing again', async () => {
    const server = new Server()
    const one = await device(server)
    const cues = [{ id: 'cue', anchor: { kind: 'song' } }] as unknown as SharedChartCue[]
    const added = makeEntry({ songUuid: 'uuid-mine', local: true, order: 1 })
    const setlist = must(await one.db.getSetlist('set'))
    await one.db.saveSetlist({
      ...setlist,
      songs: [...setlist.songs, { cues, ...added }],
    })
    const kept = must(await one.db.getSetlist('set')).songs[1]
    await one.sync()
    const sent = server.body.setlists.set as { local: unknown[] }
    // (the text of it is hashed, so the order of the fields matters too)
    expect(JSON.stringify(sent.local)).to.equal(JSON.stringify([kept]))
    expect(sent.local[0]).to.have.deep.property('cues', cues)
    expect(await one.sync()).to.deep.equal({ sent: 0, taken: 0 })

    const two = await device(server)
    await two.sync()
    expect(must(await two.db.getSetlist('set')).songs[1]).to.deep.equal(kept)
    expect(await two.sync()).to.deep.equal({ sent: 0, taken: 0 })
  })

  describe('remembered by the names of before January 2027', () => {
    const cue = (id: string) => ({ id, anchor: { kind: 'song' } })
    const colours = (names: string[]) =>
      JSON.stringify({ chords: '#112233', ...Object.fromEntries(names.map(n => [n, '#445566'])) })
    const COLOURS = {
      was: colours(['annotation_private', 'annotation_tint']),
      is: colours(['cue_private', 'cue_tint']),
    }
    const stateOf = (field: string) =>
      JSON.stringify({ v: 2, sections: {}, capos: {}, [field]: { 'uuid-song': [cue('mine')] } })
    const remember = async (body: object) => sha256Hex(JSON.stringify(body))

    /** A device that last synced before the names changed, with the server, which answers by the names of now, as it was then */
    async function updated(field: 'annotations' | 'notes') {
      const server = new Server()
      const one = await device(server)
      const local = { ...makeEntry({ songUuid: 'uuid-mine', local: true, order: 1 }) }
      const setlist = must(await one.db.getSetlist('set'))
      await one.db.saveSetlist({
        ...setlist,
        songs: [...setlist.songs, { cues: [cue('on')], ...local } as never],
      })
      const [, kept] = must(await one.db.getSetlist('set')).songs
      const was = JSON.parse(JSON.stringify([kept]).replace('"cues"', '"annotations"'))
      const seen = {
        'setlist:set': await remember({ state: JSON.parse(stateOf(field)), local: was }),
        'setting:chart_colours_dark': await remember({ value: COLOURS.was }),
      }
      one.storage.setItem(`overlay-sync-${one.db.spaceId}`, JSON.stringify(seen))
      one.storage.setItem('state-set', stateOf('cues'))
      one.storage.setItem('chart_colours_dark', COLOURS.is)
      server.body.settings = { chart_colours_dark: COLOURS.is }
      server.set('setlists', 'set', {
        state: JSON.parse(stateOf('cues')),
        local: JSON.parse(JSON.stringify([kept])),
      })
      server.calls.length = 0
      return { server, one }
    }

    for (const field of ['annotations', 'notes'] as const) {
      it(`changes nothing when nobody has (${field})`, async () => {
        const { server, one } = await updated(field)
        expect(await one.sync()).to.deep.equal({ sent: 0, taken: 0 })
        expect(await one.sync()).to.deep.equal({ sent: 0, taken: 0 })
        expect(server.calls.filter(call => call.startsWith('PUT'))).to.deep.equal([])
      })
    }

    it('takes what another device changed since, and does not send its own over it', async () => {
      const { server, one } = await updated('annotations')
      const theirs = { v: 2, sections: {}, capos: {}, cues: { 'uuid-song': [cue('theirs')] } }
      server.set('setlists', 'set', { state: theirs })
      server.body.settings = { chart_colours_dark: '{"chords":"#000000"}' }
      expect(await one.sync()).to.deep.equal({ sent: 0, taken: 2 })
      expect(JSON.parse(must(one.storage.getItem('state-set')))).to.deep.equal(theirs)
      expect(one.storage.getItem('chart_colours_dark')).to.equal('{"chords":"#000000"}')
    })

    it('sends what was changed here since', async () => {
      const { server, one } = await updated('annotations')
      const mine = { v: 2, sections: {}, capos: {}, cues: { 'uuid-song': [cue('new')] } }
      one.storage.setItem('state-set', JSON.stringify(mine))
      one.storage.removeItem('chart_colours_dark')
      expect(await one.sync()).to.deep.equal({ sent: 2, taken: 0 })
      expect((server.body.setlists.set as { state: unknown }).state).to.deep.equal(mine)
      expect(server.body.settings.chart_colours_dark).to.equal(null)
    })

    it('knows a write of before, that was not answered, for its own', async () => {
      const { server, one } = await updated('annotations')
      const key = `overlay-sync-${one.db.spaceId}`
      const seen = JSON.parse(must(one.storage.getItem(key)))
      one.storage.setItem(
        `overlay-attempts-${one.db.spaceId}`,
        JSON.stringify({ 'setlist:set': [seen['setlist:set']] })
      )
      one.storage.setItem(key, JSON.stringify({ ...seen, 'setlist:set': 'older' }))
      // (put back here, since, to what it was before that write: that is this device's latest act, and goes)
      const mine = { v: 2, sections: {}, capos: {} }
      one.storage.setItem('state-set', JSON.stringify(mine))
      expect(await one.sync()).to.deep.equal({ sent: 1, taken: 0 })
      expect((server.body.setlists.set as { state: unknown }).state).to.deep.equal(mine)
    })
  })

  it('keeps what is here over what changed in both places, and sends it', async () => {
    const server = new Server()
    const one = await device(server)
    const two = await device(server)
    one.storage.setItem('state-set', JSON.stringify({ capo: 1 }))
    await one.sync()
    await two.sync()
    one.storage.setItem('state-set', JSON.stringify({ capo: 2 }))
    await one.sync()
    two.storage.setItem('state-set', JSON.stringify({ capo: 9 }))
    expect(await two.sync()).to.deep.equal({ sent: 1, taken: 0 })
    expect(server.body.setlists).to.deep.equal({ set: { state: { capo: 9 } } })
  })

  it('leaves what another device changed in another item alone when it sends its own', async () => {
    const server = new Server()
    const one = await device(server)
    one.storage.setItem('state-set', JSON.stringify({ capo: 1 }))
    one.storage.setItem('pitch', 'F')
    await one.sync()
    const two = await device(server)
    await two.sync()
    // the first changes a setting, the second a setlist, and each sends: neither undoes the other
    one.storage.setItem('pitch', 'Bb')
    two.storage.setItem('state-set', JSON.stringify({ capo: 6 }))
    await one.sync()
    await two.sync()
    expect(server.body.settings).to.deep.equal({ pitch: 'Bb' })
    expect(server.body.setlists).to.deep.equal({ set: { state: { capo: 6 } } })
    await one.sync()
    expect(JSON.parse(one.storage.getItem('state-set') ?? '')).to.deep.equal({ capo: 6 })
  })

  it('goes again from what is there when another device wrote first, and gives up when it keeps happening', async () => {
    const server = new Server()
    const one = await device(server)
    one.storage.setItem('pitch', 'F')
    server.interfere = 1
    expect(await one.sync()).to.deep.equal({ sent: 1, taken: 0 })
    expect(server.calls.filter(call => call.startsWith('PUT'))).to.have.length(2)
    one.storage.setItem('pitch', 'Bb')
    server.interfere = 5
    let error: unknown
    try {
      await one.sync()
    } catch (caught) {
      error = caught
    }
    expect(String(error)).to.contain('keep changing')
  })

  it('says so when the server refuses a write for another reason', async () => {
    const server = new Server()
    const one = await device(server)
    one.storage.setItem('pitch', 'F')
    const answer = server.fetch
    server.fetch = (async (input: RequestInfo | URL, init?: RequestInit) =>
      init?.method === 'PUT'
        ? Response.json({ error: 'Not allowed' }, { status: 400 })
        : answer(input, init)) as typeof fetch
    let error: unknown
    try {
      await one.sync()
    } catch (caught) {
      error = caught
    }
    expect(String(error)).to.contain('Not allowed')
  })

  it('sends a removal, and does not clear what is kept when the server stops showing it', async () => {
    const server = new Server()
    const one = await device(server)
    one.storage.setItem('state-set', JSON.stringify({ capo: 2 }))
    await one.sync()
    one.storage.removeItem('state-set')
    expect(await one.sync()).to.deep.equal({ sent: 1, taken: 0 })
    // (said as an overlay with nothing in it, so that another device deletes it too: docs/SYNC_ARCHITECTURE.md)
    expect(server.body.setlists).to.deep.equal({ set: {} })
    // (the person left the church: the server shows nothing, and the device keeps its own)
    one.storage.setItem('state-set', JSON.stringify({ capo: 3 }))
    await one.sync()
    server.body.setlists = {}
    server.version++
    expect(await one.sync()).to.deep.equal({ sent: 0, taken: 0 })
    expect(JSON.parse(one.storage.getItem('state-set') ?? '')).to.deep.equal({ capo: 3 })
  })

  it('takes nothing for a setlist or song this device does not have yet', async () => {
    const server = new Server()
    const one = await device(server)
    server.set('setlists', 'other', { state: { capo: 1 } })
    server.set('songs', 'other', { padSetId: 'P1' })
    expect(await one.sync()).to.deep.equal({ sent: 0, taken: 0 })
    expect(one.storage.getItem('state-other')).to.equal(null)
  })

  it('chooses the default version for a song id, ignores a state that is not JSON, and adds to settings already kept', async () => {
    const server = new Server()
    const one = await device(server)
    await one.db.saveSong(
      makeSong({ uuid: 'uuid-alt', id: 'title-two', isDefault: false, versionLabel: 'Alt' })
    )
    await one.db.saveSong(
      makeSong({
        uuid: 'uuid-main',
        id: 'title-two',
        isDefault: true,
        chordproFileId: 'chordpro-two',
      })
    )
    one.storage.setItem('state-set', '{not json')
    one.storage.setItem(
      `song-prefs-${one.db.spaceId}`,
      // (and a song's settings that are not settings at all are not sent)
      JSON.stringify({ 'title-two': { padSetId: 'P1' }, 'title-song': 'not settings' })
    )
    expect(await one.sync()).to.deep.equal({ sent: 1, taken: 0 })
    expect(Object.keys(server.body.songs)).to.deep.equal(['uuid-main'])
    // (a device with settings of its own for another song keeps them when this one arrives)
    const two = await device(server)
    two.storage.setItem(
      `song-prefs-${two.db.spaceId}`,
      JSON.stringify({ 'title-song': { padSetId: 'P8' } })
    )
    await two.db.saveSong(
      makeSong({ uuid: 'uuid-main', id: 'title-two', chordproFileId: 'chordpro-two' })
    )
    await two.sync()
    expect(JSON.parse(two.storage.getItem(`song-prefs-${two.db.spaceId}`) ?? '')).to.deep.equal({
      'title-song': { padSetId: 'P8' },
      'title-two': { padSetId: 'P1' },
    })
  })

  it('takes no capo kept for a song, and takes one sent before off the server', async () => {
    const server = new Server()
    const one = await device(server)
    const prefs = `song-prefs-${one.db.spaceId}`
    // (sent by a build from before a capo was the setlist’s alone)
    server.set('songs', 'uuid-song', { capo: 4 })
    expect(await one.sync()).to.deep.equal({ sent: 0, taken: 0 })
    expect(one.storage.getItem(prefs)).to.equal(null)
    // (a song that held only a capo holds nothing now)
    expect(server.body.songs).to.deep.equal({ 'uuid-song': {} })
    // and one kept with other settings goes, the others stay
    server.set('songs', 'uuid-song', { capo: 4, padSetId: 'P1' })
    expect(await one.sync()).to.deep.equal({ sent: 0, taken: 1 })
    expect(JSON.parse(one.storage.getItem(prefs) ?? '')).to.deep.equal({
      'title-song': { padSetId: 'P1' },
    })
    expect(server.body.songs).to.deep.equal({ 'uuid-song': { padSetId: 'P1' } })
    server.calls.length = 0
    expect(await one.sync()).to.deep.equal({ sent: 0, taken: 0 })
    expect(server.calls).to.deep.equal(['GET /api/v2/account/overlays'])
  })

  it('takes an overlay with nothing in it as nothing kept', async () => {
    const server = new Server()
    const one = await device(server)
    server.set('setlists', 'set', {})
    one.storage.setItem('state-set', JSON.stringify({ capo: 2 }))
    expect(await one.sync()).to.deep.equal({ sent: 1, taken: 0 })
    server.set('setlists', 'set', {})
    expect(await one.sync()).to.deep.equal({ sent: 0, taken: 1 })
    expect(one.storage.getItem('state-set')).to.equal(null)
  })

  it('keeps the cues on the server when a device set up again wrote the setlist’s state before its first sync', async () => {
    const server = new Server()
    const one = await device(server)
    const note = { id: 'n1', modified: '2026-11-01T00:00:00Z', text: 'drop out' }
    one.storage.setItem(
      'state-set',
      JSON.stringify({
        v: 2,
        sections: { 'uuid-song': { 0: 'hidden' } },
        cues: { 'uuid-song': [note] },
      })
    )
    await one.sync()
    // (the device wiped and set up again: the page kept the setlist's state before anything was taken)
    const again = await device(server)
    again.storage.setItem(
      'state-set',
      JSON.stringify({ v: 2, sections: {}, capos: { 'uuid-song': 2 } })
    )
    const told: string[] = []
    const listen = (event: SetlistStateTakenEvent) => told.push(event.setlistId)
    window.addEventListener(SetlistStateTakenEvent.type, listen)
    try {
      expect(await again.sync()).to.deep.equal({ sent: 1, taken: 1 })
    } finally {
      window.removeEventListener(SetlistStateTakenEvent.type, listen)
    }
    const both = {
      v: 2,
      sections: { 'uuid-song': { 0: 'hidden' } },
      cues: { 'uuid-song': [note] },
      capos: { 'uuid-song': 2 },
    }
    expect(JSON.parse(again.storage.getItem('state-set') ?? '')).to.deep.equal(both)
    expect(server.body.setlists).to.deep.equal({ set: { state: both } })
    expect(told).to.deep.equal(['set'])
    // and it is settled: nothing goes again, and the first device takes the capo
    server.calls.length = 0
    expect(await again.sync()).to.deep.equal({ sent: 0, taken: 0 })
    expect(server.calls).to.deep.equal(['GET /api/v2/account/overlays'])
    expect(await one.sync()).to.deep.equal({ sent: 0, taken: 1 })
    expect(JSON.parse(one.storage.getItem('state-set') ?? '')).to.deep.equal(both)
  })

  it('keeps the cues of two devices that each kept some before either synced, the later where both changed one', async () => {
    const server = new Server()
    const one = await device(server)
    const two = await device(server)
    const at = (modified: string, text: string) => ({ id: text.slice(0, 1), modified, text })
    one.storage.setItem(
      'state-set',
      JSON.stringify({
        cues: { 'uuid-song': [at('2026-11-02', 'a new'), at('2026-11-01', 'b')] },
      })
    )
    two.storage.setItem(
      'state-set',
      JSON.stringify({
        cues: { 'uuid-song': [at('2026-11-01', 'a old'), at('2026-11-01', 'c')] },
      })
    )
    await one.sync()
    expect(await two.sync()).to.deep.equal({ sent: 1, taken: 1 })
    expect(server.body.setlists).to.deep.equal({
      set: {
        state: {
          cues: {
            'uuid-song': [at('2026-11-02', 'a new'), at('2026-11-01', 'b'), at('2026-11-01', 'c')],
          },
        },
      },
    })
  })

  it('takes what is there, sending nothing, when a device set up again keeps nothing more than it', async () => {
    const server = new Server()
    const one = await device(server)
    one.storage.setItem('state-set', JSON.stringify({ capo: 2, sections: { x: 1 } }))
    await one.sync()
    const again = await device(server)
    again.storage.setItem('state-set', JSON.stringify({ sections: {} }))
    expect(await again.sync()).to.deep.equal({ sent: 0, taken: 1 })
    expect(JSON.parse(again.storage.getItem('state-set') ?? '')).to.deep.equal({
      capo: 2,
      sections: { x: 1 },
    })
    // (the same as is there: nothing is taken or sent)
    const same = await device(server)
    same.storage.setItem('state-set', JSON.stringify({ capo: 2, sections: { x: 1 } }))
    expect(await same.sync()).to.deep.equal({ sent: 0, taken: 0 })
  })

  it('syncs only the setlists’ overlays for a church team’s space, leaving the songs’ and the settings alone', async () => {
    const server = new Server()
    server.set('songs', 'uuid-song', { padSetId: 'P1' })
    server.body.settings = { pitch: 'Bb' }
    server.set('setlists', 'set', { state: { capo: 3 } })
    const team = await device(server, 'setlists')
    team.storage.setItem(
      `song-prefs-${team.db.spaceId}`,
      JSON.stringify({ 'title-song': { padSetId: 'P9' } })
    )
    team.storage.setItem('pitch', 'F')
    expect(await team.sync()).to.deep.equal({ sent: 0, taken: 1 })
    expect(JSON.parse(team.storage.getItem('state-set') ?? '')).to.deep.equal({ capo: 3 })
    expect(team.storage.getItem('pitch')).to.equal('F')
    expect(server.body.songs).to.deep.equal({ 'uuid-song': { padSetId: 'P1' } })
    expect(server.body.settings).to.deep.equal({ pitch: 'Bb' })
    team.storage.setItem('state-set', JSON.stringify({ capo: 5 }))
    expect(await team.sync()).to.deep.equal({ sent: 1, taken: 0 })
    expect(server.body.setlists).to.deep.equal({ set: { state: { capo: 5 } } })
    expect(server.body.settings).to.deep.equal({ pitch: 'Bb' })
  })

  it('sends a great many items in one write', async () => {
    const server = new Server()
    const one = await device(server)
    for (let n = 0; n < 120; n++) {
      await one.db.saveSetlist(makeSetlist({ id: `s${n}`, songs: [] }))
      one.storage.setItem(`state-s${n}`, JSON.stringify({ n }))
    }
    expect((await one.sync()).sent).to.equal(120)
    expect(server.calls.filter(call => call.startsWith('PUT'))).to.have.length(1)
  })
})

function must<T>(value: T | null | undefined): T {
  if (value === null || value === undefined) throw new Error('expected a value')
  return value
}
