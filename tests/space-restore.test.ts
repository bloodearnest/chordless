import { expect } from '@open-wc/testing'
import { scoreRecord } from '../src/js/score/score-record.ts'
import { createExport, readExport, type SpaceExport } from '../src/js/spaces/space-export.ts'
import { planReset, resetToExport } from '../src/js/spaces/space-restore.ts'
import { hashText } from '../src/js/utils/hash.ts'
import { makeEntry } from './builders.ts'
import { addSong, useDevices } from './device-harness.ts'
import { must } from './must.ts'
import { suppressConsoleLogs } from './test-helpers.ts'

const { describe, it } = window

suppressConsoleLogs()

const NUMBERS = '{title: Alpha}\n{key: C}\n[1]Alpha [4]line'
const LETTERS = '{title: Alpha}\n{key: G}\n[G]Alpha [C]line'
const BETA = '{title: Beta}\n{key: D}\n[D]Beta line'

describe('Reset from import (resetToExport)', () => {
  const { makeDevice, addSetlist } = useDevices()

  /** A device with a library: Alpha (as numbers) and Beta, and a setlist with both */
  async function library() {
    const phone = await makeDevice('phone')
    await addSong(phone, { uuid: 'alpha', title: 'Alpha', content: NUMBERS })
    await addSong(phone, { uuid: 'beta', title: 'Beta', content: BETA })
    const setlist = await addSetlist(phone, {
      name: 'Sunday',
      songs: [
        makeEntry({ songId: 'title-alpha', songUuid: 'alpha', key: 'G' }),
        makeEntry({ songId: 'title-beta', songUuid: 'beta', key: 'D', order: 1 }),
      ],
    })
    return { phone, setlist }
  }

  /** What the space holds now, as a file read back */
  async function fileOf(phone: { db: Parameters<typeof createExport>[0] }): Promise<SpaceExport> {
    return readExport(new Blob([await createExport(phone.db, 'Space')]))
  }

  /** The file with one chart's text replaced, as a repair made off to the side would */
  function withChart(exported: SpaceExport, uuid: string, content: string): SpaceExport {
    const song = must(exported.songs.find(s => s.uuid === uuid))
    exported.chordpro.set(song.chordproFileId, content)
    song.contentHash = hashText(content)
    return exported
  }

  it('plans nothing for a file that is what the space holds', async () => {
    const { phone } = await library()
    const plan = await planReset(await fileOf(phone), phone.db)
    expect(plan).to.deep.include({
      songsSame: 2,
      songsOnlyHere: 0,
      setlistsSame: 1,
      setlistsOnlyHere: 0,
    })
    expect(plan.songsReplaced).to.have.length(0)
    expect(plan.setlistsReplaced).to.have.length(0)
  })

  it('keeps the deletion state and unsent deletion when resetting an archived chart from export', async () => {
    const { phone, setlist } = await library()
    await phone.db.setSongDeleted('alpha', true)
    const original = must(await phone.db.getSong('alpha'))
    const exported = withChart(await fileOf(phone), 'alpha', LETTERS)
    expect(exported.songs.find(song => song.uuid === 'alpha')?.deletedAt).to.equal(
      original.deletedAt
    )
    await resetToExport(exported, phone.db)
    expect(await phone.db.getSong('alpha')).to.include({
      deletedAt: original.deletedAt,
      deletionChange: original.deletionChange,
    })
    expect((await phone.db.getSetlist(setlist.id))?.songs[0].songUuid).to.equal('alpha')
  })

  it('replaces a changed chart in place: same song, same chart record, same file in Drive', async () => {
    const { phone } = await library()
    const before = must(await phone.db.getSong('alpha'))
    const repaired = withChart(await fileOf(phone), 'alpha', LETTERS)

    const report = await resetToExport(repaired, phone.db)

    expect(report).to.deep.include({ songsReplaced: 1, songsAdded: 0, songsSame: 1 })
    const after = must(await phone.db.getSong('alpha'))
    expect(after.uuid).to.equal('alpha')
    expect(after.chordproFileId).to.equal(before.chordproFileId)
    expect(must(await phone.db.getChordPro(after.chordproFileId)).content).to.equal(LETTERS)
    expect(after.contentHash).to.equal(hashText(LETTERS))
  })

  it('leaves what is the same alone', async () => {
    const { phone } = await library()
    const before = must(await phone.db.getSong('beta'))
    await resetToExport(withChart(await fileOf(phone), 'alpha', LETTERS), phone.db)
    expect(must(await phone.db.getSong('beta'))).to.deep.equal(before)
  })

  it('adds a chart and a setlist the space lacks, with their ids, and keeps what is only here', async () => {
    const { phone, setlist } = await library()
    const file = await fileOf(phone)
    // (the file is of a space with Gamma and no Beta, and a setlist the space does not have)
    const other = await makeDevice('other')
    await addSong(other, { uuid: 'gamma', title: 'Gamma', content: '{title: Gamma}\n[A]Gamma' })
    await addSetlist(other, {
      id: 'set-gamma',
      name: 'Gamma night',
      songs: [makeEntry({ songId: 'title-gamma', songUuid: 'gamma' })],
    })
    const gamma = await fileOf(other)
    file.songs = file.songs.filter(s => s.uuid !== 'beta').concat(gamma.songs)
    for (const [name, content] of gamma.chordpro) file.chordpro.set(name, content)
    file.setlists = file.setlists.concat(gamma.setlists)

    const report = await resetToExport(file, phone.db)

    expect(report).to.deep.include({
      songsAdded: 1,
      songsOnlyHere: 1,
      setlistsAdded: 1,
      setlistsSame: 1,
    })
    expect(must(await phone.db.getSong('gamma')).title).to.equal('Gamma')
    expect(must(await phone.db.getSong('beta')).title, 'only here: kept').to.equal('Beta')
    expect(must(await phone.db.getSetlist('set-gamma')).songs[0].songUuid).to.equal('gamma')
    expect(must(await phone.db.getSetlist(setlist.id)).name).to.equal('Sunday')
  })

  it('replaces a changed setlist', async () => {
    const { phone, setlist } = await library()
    const file = await fileOf(phone)
    file.setlists[0].name = 'Sunday (fixed)'

    const report = await resetToExport(file, phone.db)

    expect(report.setlistsReplaced).to.equal(1)
    const after = must(await phone.db.getSetlist(setlist.id))
    expect(after.name).to.equal('Sunday (fixed)')
  })

  it('keeps what a file does not say of a setlist it replaces: what a newer app put in it, and the songs added for oneself', async () => {
    const { phone, setlist } = await library()
    const file = await fileOf(phone)
    file.setlists[0].name = 'Sunday (fixed)'
    await phone.db.updateSetlist(setlist.id, draft => {
      Object.assign(draft, { unknown: { later: 1 }, spaceDataBody: { later: 2 } })
      Object.assign(draft.songs[0], { unknown: { later: 3 }, spaceDataExtra: { later: 4 } })
      draft.songs.push(makeEntry({ songId: 'title-mine', songUuid: 'mine', local: true }))
    })
    await resetToExport(file, phone.db)
    const after = must(await phone.db.getSetlist(setlist.id))
    expect(after.name).to.equal('Sunday (fixed)')
    expect(after).to.deep.include({ unknown: { later: 1 }, spaceDataBody: { later: 2 } })
    expect(after.songs[0]).to.deep.include({ unknown: { later: 3 }, spaceDataExtra: { later: 4 } })
    expect(after.songs.map(song => song.songId)).to.deep.equal([
      'title-alpha',
      'title-beta',
      'title-mine',
    ])
  })

  it('brings back a setlist deleted here that the file has', async () => {
    const { phone, setlist } = await library()
    const file = await fileOf(phone)
    await phone.db.updateSetlist(setlist.id, draft => {
      draft.deletedAt = new Date().toISOString()
    })

    const report = await resetToExport(file, phone.db)

    expect(report.setlistsAdded).to.equal(1)
    expect(must(await phone.db.getSetlist(setlist.id)).deletedAt).to.equal(undefined)
  })

  it('says which changes it undoes: those made here after the file was made', async () => {
    const { phone } = await library()
    const file = await fileOf(phone)
    const old = '2020-01-01T00:00:00.000Z'
    must(file.songs.find(s => s.uuid === 'alpha')).modifiedDate = old
    withChart(file, 'alpha', LETTERS)
    const plan = await planReset(file, phone.db)
    expect(plan.songsReplaced).to.deep.equal([{ id: 'alpha', label: 'Alpha', newerHere: true }])

    must(file.songs.find(s => s.uuid === 'alpha')).modifiedDate = '2999-01-01T00:00:00.000Z'
    const later = await planReset(file, phone.db)
    expect(later.songsReplaced[0].newerHere).to.equal(false)
  })

  it("puts the file's lead sheets on songs that have none, and keeps one that is there", async () => {
    const { phone } = await library()
    await phone.db.saveScore(scoreRecord('alpha', '<score-partwise>a</score-partwise>', 'G'))
    await phone.db.saveScore(scoreRecord('beta', '<score-partwise>b</score-partwise>', 'D'))
    const exported = await fileOf(phone)
    expect(exported.scores).to.have.length(2)
    // here: Alpha's sheet lost (as in a space made from an export before sheets were in it), Beta's changed
    await phone.db.deleteScore('alpha')
    await phone.db.saveScore(scoreRecord('beta', '<score-partwise>mine</score-partwise>', 'D'))

    const report = await resetToExport(exported, phone.db)

    expect(report.scoresAdded).to.equal(1)
    expect(must(await phone.db.getScore('alpha')).xml).to.contain('>a<')
    expect(must(await phone.db.getScore('beta')).xml).to.contain('mine')
  })

  it('does nothing twice: a second reset to the same file finds it all the same', async () => {
    const { phone } = await library()
    const file = withChart(await fileOf(phone), 'alpha', LETTERS)
    await resetToExport(file, phone.db)
    const again = await resetToExport(file, phone.db)
    expect(again).to.deep.include({ songsReplaced: 0, songsAdded: 0, setlistsReplaced: 0 })
  })

  it('skips a chart whose text the file does not hold, and goes on with the rest', async () => {
    const { phone } = await library()
    const file = withChart(await fileOf(phone), 'alpha', LETTERS)
    withChart(file, 'beta', '{title: Beta}\n[E]Beta changed')
    file.chordpro.delete(must(file.songs.find(s => s.uuid === 'alpha')).chordproFileId)

    const report = await resetToExport(file, phone.db)

    expect(report.songsReplaced, 'both were planned').to.equal(2)
    const alpha = must(await phone.db.getSong('alpha'))
    expect(must(await phone.db.getChordPro(alpha.chordproFileId)).content).to.equal(NUMBERS)
    const beta = must(await phone.db.getSong('beta'))
    expect(must(await phone.db.getChordPro(beta.chordproFileId)).content).to.contain('Beta changed')
  })
})
