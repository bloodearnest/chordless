/** The changes of a song on its lead sheet that are not saved (chord-session.ts). What typing does is in line-chords.test.ts, and the editor in song-editor.test.ts */
import { expect } from '@open-wc/testing'
import type { SongRecord } from '../src/js/data-types.ts'
import { type ChordlessDB, openSpace } from '../src/js/db.ts'
import { ChordSession } from '../src/js/library/chord-session.ts'
import { undoFixes } from '../src/js/library/edited-chart.ts'
import { createSong } from '../src/js/library/song-add.ts'
import { readMusicXml } from '../src/js/score/score-musicxml-read.ts'
import { changeLine, type WordChange } from '../src/js/score/sheet-words.ts'
import { createSpace, deleteSpace } from '../src/js/spaces/space.ts'
import { must } from './must.ts'
import { addMorning, addRedSky, addStars, RED_SKY } from './red-sky.ts'
import { suppressConsoleLogs } from './test-helpers.ts'

const { describe, it, beforeEach, afterEach } = window

suppressConsoleLogs()

const G = { bar: 0, index: 0 }
const C = { bar: 0, index: 2 }
const D = { bar: 1, index: 0 }

describe('the changes of a song that are not saved', () => {
  let spaceId: string
  let db: ChordlessDB
  let song: SongRecord

  beforeEach(async () => {
    spaceId = (await createSpace(`Session ${crypto.randomUUID().slice(0, 8)}`)).id
    db = await openSpace(spaceId)
    song = await addRedSky(db)
  })
  afterEach(async () => {
    sessionStorage.clear()
    db.db?.close()
    await deleteSpace(spaceId)
  })

  const start = async (uuid = song.uuid) => must(await ChordSession.open(db, uuid))
  const lineOf = (session: ChordSession, section: number) =>
    must(session.shown.sections[section]?.lines[0])
  const typeWords = (session: ChordSession, text: string, section = 0) => {
    for (const change of changeLine(text, lineOf(session, section).words) as WordChange[])
      session.setWords(change)
  }

  it('are only of a song that was made from its lead sheet', async () => {
    const typed = await createSong('{title: Typed}\n{key: G}\n[G]Words', {}, db)
    expect(await ChordSession.open(db, typed.uuid)).to.equal(null)
    expect(await ChordSession.open(db, 'gone')).to.equal(null)
  })

  it('are in the song as it is given to be changed, with which each chord is on the sheet', async () => {
    const session = await start()
    expect(session.shown.text).to.equal(RED_SKY)
    expect(session.shown).to.equal(session.shown)
    session.set(C, 'Am7')
    expect(session.shown.text).to.contain('[G]Red [Am7]sky').and.to.contain('[G]Blue [Am7]sea')
    expect(session.shown.sections.map(({ label }) => label)).to.deep.equal([
      'VERSE 1',
      'VERSE 2',
      'CHORUS',
    ])
    expect(lineOf(session, 1).units.flat()).to.deep.equal([
      { lyrics: 'Blue ', chord: 'G', at: G },
      { lyrics: 'sea', chord: 'Am7', at: C },
    ])
    expect(session.sungIn(C)).to.deep.equal(['VERSE 1', 'VERSE 2'])
    expect(session.sungIn(D)).to.deep.equal(['CHORUS'])
  })

  describe('can be chords more', () => {
    const [ING, COMES] = [
      { bar: 0, start: 1 },
      { bar: 0, start: 2 },
    ]
    const placesOf = (session: ChordSession, section = 0) =>
      lineOf(session, section)
        .places.flat()
        .map(({ lyrics, chord, at, free }) => [lyrics, chord, at ?? free])

    it('on any syllable that has none, in all the verses that sing it', async () => {
      const session = await start((await addMorning(db)).uuid)
      expect(placesOf(session)).to.deep.equal([
        ['Morn', 'G', G],
        ['ing ', '', ING],
        ['comes', '', COMES],
      ])
      expect(session.sungIn(ING)).to.deep.equal(['VERSE 1', 'VERSE 2'])
      session.set(ING, 'D')
      expect(session.shown.text).to.contain('[G]Morn[D]ing comes').and.to.contain('[G]Eve[D]ning')
      expect(placesOf(session, 1)[1]).to.deep.equal(['ning ', 'D', ING])
      expect(lineOf(session, 0).units.flat()[1]?.at).to.deep.equal(ING)
      expect([session.count, session.lines.length]).to.deep.equal([1, 2])

      // Taken out again, it is nothing that was changed
      session.set(ING, null)
      expect([session.count, session.changes.chords]).to.deep.equal([0, []])
    })

    it('but not on what is on no note', async () => {
      const morning = await addMorning(db)
      const chart = must(await db.getChordPro(morning.chordproFileId))
      await db.saveChordPro({ ...chart, content: chart.content.replace('[G]Morn', '– [G]Morn') })
      expect(placesOf(await start(morning.uuid))[0]).to.deep.equal(['– ', '', undefined])
    })

    it('where one was taken out, which is then that one changed', async () => {
      const session = await start()
      session.set(C, null)
      expect(placesOf(session)[1]).to.deep.equal(['sky', '', C])
    })

    it('kept until they are saved: as a fix, which can be added to and taken back, or a variant, which can be changed again', async () => {
      const morning = await addMorning(db)
      const first = await start(morning.uuid)
      first.set(COMES, 'Em')
      const session = await start(morning.uuid)
      expect(session.count).to.equal(1)
      const saved = await session.save({ label: 'Evening', byDefault: false })
      const again = await start(saved.song.uuid)
      expect(placesOf(again)[2]).to.deep.equal(['comes', 'Em', { bar: 0, index: 1 }])
      again.set({ bar: 0, index: 1 }, null)
      expect(again.shown.text).to.not.contain('[Em]')

      await session.fix()
      session.clear()
      const fixed = await start(morning.uuid)
      expect([fixed.count, placesOf(fixed)[2]]).to.deep.equal([0, ['comes', 'Em', COMES]])
      fixed.set(ING, 'D')
      await fixed.fix()
      fixed.clear()
      const xml = must(await db.getScore(morning.uuid)).xml
      expect(must(readMusicXml(xml)).fixes?.added).to.have.length(2)
      await undoFixes(db, morning.uuid)
      expect((await start(morning.uuid)).shown.text).to.not.match(/\[(Em|D)\]/)
    })
  })

  it('are the last of each chord, and none for one that is what it was; they are taken back one at a time', async () => {
    const session = await start()
    session.set(G, 'Em')
    session.set(G, null)
    session.set(D, 'Bm')
    expect(session.changes.chords).to.deep.equal([
      { ...G, to: null },
      { ...D, to: 'Bm' },
    ])
    session.undo()
    session.undo()
    expect(session.changes.chords).to.deep.equal([{ ...G, to: 'Em' }])
    session.set(G, 'G')
    expect(session.count).to.equal(0)
    session.undo()
    session.undo()
    expect(session.shown.text).to.equal(RED_SKY)
    expect(sessionStorage.length).to.equal(0)
  })

  it('are given up all at once, with a way back', async () => {
    const session = await start()
    session.set(G, 'Em')
    const restore = session.clear()
    expect(session.count).to.equal(0)
    restore()
    expect(session.count).to.equal(1)
  })

  it('are there again when the song is come back to, but not over another chart', async () => {
    ;(await start()).set(G, 'Em')
    expect((await start()).changes.chords).to.deep.equal([{ ...G, to: 'Em' }])
    const key = must(sessionStorage.key(0))
    sessionStorage.setItem(key, must(sessionStorage.getItem(key)).replace('Red Sky', 'Red Sea'))
    expect((await start()).count).to.equal(0)
  })

  it('are still there where the device has no room to keep them', async () => {
    const session = await start()
    const setItem = Storage.prototype.setItem
    Storage.prototype.setItem = () => {
      throw new Error('full')
    }
    try {
      session.set(G, 'Em')
    } finally {
      Storage.prototype.setItem = setItem
    }
    expect(session.count).to.equal(1)
  })

  it('are of words too, which are known by their notes, and say which sections sing them', async () => {
    const session = await start()
    const [red, sky] = lineOf(session, 0).words
    expect(red).to.deep.equal({
      parts: ['Red'],
      at: [{ bar: 0, voice: 0, event: 0, row: 0 }],
      sungIn: ['VERSE 1'],
    })
    expect(sky?.parts).to.deep.equal(['sky'])
    typeWords(session, 'Red sun')
    expect(session.shown.text).to.contain('[G]Red [C]sun').and.to.contain('[G]Blue [C]sea')
    session.set(D, 'Em')
    expect(session.count).to.equal(2)
    expect((await start()).shown.text)
      .to.contain('[C]sun')
      .and.to.contain('[Em]night')
    session.undo()
    typeWords(session, 'Red sky')
    expect(session.count).to.equal(0)
  })

  it('that join words and then change them again are as they were last, and counted by what was done', async () => {
    const session = await start()
    typeWords(session, 'Red-sky')
    expect(session.shown.text).to.contain('[G]Red[C]sky')
    expect(session.count).to.equal(1)
    typeWords(session, 'Red-sea')
    typeWords(session, 'Bed sea')
    expect(session.shown.text).to.contain('[G]Bed [C]sea')
    expect(
      session.changes.words.map(({ shown, to, isJoined }) => [shown, to, isJoined])
    ).to.deep.equal([
      ['Red', 'Bed', false],
      ['sky', 'sea', false],
    ])
    typeWords(session, 'Red sky')
    expect(session.shown.text).to.equal(RED_SKY)
  })

  it('are of no words where they are not those of the sheet, and its chords still are', async () => {
    const text = RED_SKY.replace('night', 'light').replace('Red Sky', 'Red Light')
    const other = await createSong(text, { importSource: 'songselect-lead-sheet' }, db)
    await db.saveScore({ ...must(await db.getScore(song.uuid)), uuid: other.uuid })
    const session = await start(other.uuid)
    expect(lineOf(session, 2).words).to.deep.equal([])
    session.set(D, 'Em')
    expect(session.shown.text).to.contain('[Em]light')
  })

  it('kept by an app that had words in another form are left out', async () => {
    ;(await start()).set(G, 'Em')
    const key = must(sessionStorage.key(0))
    const draft = JSON.parse(must(sessionStorage.getItem(key)))
    draft.log.push({ word: [{ bar: 0, voice: 0, event: 0, row: 0 }], shown: ['Red'], to: ['Bed'] })
    sessionStorage.setItem(key, JSON.stringify(draft))
    expect((await start()).count).to.equal(1)
  })

  it('are told line by line, as it was and is', async () => {
    const session = await start()
    expect(session.lines).to.deep.equal([])
    typeWords(session, 'Red sun')
    session.set(D, null)
    expect(session.lines).to.deep.equal([
      { section: 'VERSE 1', from: '[G]Red [C]sky', to: '[G]Red [C]sun' },
      { section: 'CHORUS', from: '[D]night', to: 'night' },
    ])
  })

  it('that take out a line of chords alone leave the others told as they are', async () => {
    const session = await start((await addStars(db)).uuid)
    for (const index of [0, 1, 2]) session.set({ bar: 2, index }, null)
    session.set({ bar: 1, index: 0 }, 'Bm')
    expect(session.lines.map(({ to }) => to)).to.deep.equal(['[Bm]Stars', ''])
  })
})
