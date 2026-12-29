import { expect } from '@open-wc/testing'
import type { ChordlessDB } from '../src/js/db.ts'
import {
  copyAsVariant,
  editChart,
  editsAreBehind,
  keepEdits,
  resetEdit,
} from '../src/js/library/chart-edit.ts'
import { createSong } from '../src/js/library/song-add.ts'
import { writeMusicXml } from '../src/js/score/score-musicxml.ts'
import { scoreRecord } from '../src/js/score/score-record.ts'
import { openDefaultSpace } from '../src/js/spaces/all-spaces.ts'
import { sha256Hex } from '../src/js/utils/bytes.ts'
import { must } from './must.ts'
import { measure, melodyOf } from './score-build.ts'
import { suppressConsoleLogs } from './test-helpers.ts'

const { describe, it, before } = window

describe('editing a row’s ChordPro', () => {
  let db: ChordlessDB
  suppressConsoleLogs()
  before(async () => {
    db = await openDefaultSpace()
  })

  const chart = (words = 'Holy is the Lord God Almighty') =>
    `{title: T}\n{key: C}\n\n{comment: Verse 1}\n[C]${words}`

  /** A song with this chart, and its record */
  async function song(text = chart()) {
    return createSong(text.replace('{title: T}', `{title: T ${crypto.randomUUID()}}`), {}, db)
  }
  const shown = async (uuid: string) => {
    const row = must(await db.getSong(uuid))
    return must(await db.getChordPro(row.chordproFileId))
  }

  it('shows the edited text, and keeps the text before the first edit with its hash', async () => {
    const row = await song()
    const before = (await shown(row.uuid)).content
    await editChart(db, row.uuid, chart('Holy is the Lamb'))
    const edited = await shown(row.uuid)
    expect(edited.content).to.equal(chart('Holy is the Lamb'))
    expect(edited.base).to.equal(before)
    expect(edited.editedFrom).to.equal(await sha256Hex(before))
    expect(must(await db.getSong(row.uuid)).contentHash).to.equal(edited.contentHash)
    // (a second edit is of the same base)
    await editChart(db, row.uuid, chart('Holy is the Lamb who was slain'))
    const again = await shown(row.uuid)
    expect(again.base).to.equal(before)
    expect(again.editedFrom).to.equal(edited.editedFrom)
    // (the same text is no edit)
    await editChart(db, row.uuid, again.content)
    expect((await shown(row.uuid)).modifiedDate).to.equal(again.modifiedDate)
  })

  it('is no edit when the text goes back to what it was, and has none to give back then', async () => {
    const row = await song()
    const before = (await shown(row.uuid)).content
    await editChart(db, row.uuid, chart('Other words'))
    await editChart(db, row.uuid, before)
    const back = await shown(row.uuid)
    expect(back.content).to.equal(before)
    expect(back.base).to.equal(undefined)
    expect(back.editedFrom).to.equal(undefined)
    await resetEdit(db, row.uuid)
    expect((await shown(row.uuid)).content).to.equal(before)
  })

  it('gives back the text before the edits', async () => {
    const row = await song()
    const before = (await shown(row.uuid)).content
    await editChart(db, row.uuid, chart('Other words'))
    await resetEdit(db, row.uuid)
    const reset = await shown(row.uuid)
    expect(reset.content).to.equal(before)
    expect(reset.base).to.equal(undefined)
    expect(must(await db.getSong(row.uuid)).contentHash).to.equal(reset.contentHash)
  })

  it('does nothing for a row that is not there', async () => {
    await editChart(db, 'none', 'text')
    await resetEdit(db, 'none')
    await keepEdits(db, 'none')
    expect(await editsAreBehind(db, 'none')).to.equal(false)
  })

  it('knows when the edits were made on an older text, and keeps them on the new one when told to', async () => {
    const row = await song()
    expect(await editsAreBehind(db, row.uuid)).to.equal(false)
    await keepEdits(db, row.uuid)
    await editChart(db, row.uuid, chart('Other words'))
    expect(await editsAreBehind(db, row.uuid)).to.equal(false)
    // (the row is made again from a new PDF: the new text is beside the edit, and the edit is of the one before)
    const edited = await shown(row.uuid)
    await db.saveChordPro({ ...edited, base: chart('A better text') })
    expect(await editsAreBehind(db, row.uuid)).to.equal(true)
    await keepEdits(db, row.uuid)
    expect(await editsAreBehind(db, row.uuid)).to.equal(false)
    expect((await shown(row.uuid)).content).to.equal(chart('Other words'))
  })

  it('copies what the row shows as a variant of it, named, and leaves the edit on the row', async () => {
    const row = await song()
    // (an edit of the same song: it keeps the chart's title)
    const text = (await shown(row.uuid)).content.replace('Lord God Almighty', 'Lamb')
    await editChart(db, row.uuid, text)
    const variant = await copyAsVariant(db, row.uuid, 'My version')
    expect(variant.variantOf).to.equal(row.uuid)
    expect(variant.variantLabel).to.equal('My version')
    expect(variant.isDefault).to.equal(false)
    expect((await shown(variant.uuid)).content).to.equal(text)
    expect((await shown(variant.uuid)).base).to.equal(undefined)
    expect((await shown(row.uuid)).base).not.to.equal(undefined)
    let failed = false
    await copyAsVariant(db, 'none', 'x').catch(() => {
      failed = true
    })
    expect(failed).to.equal(true)
  })

  it('copies all of the song that this device has: its order, key, tempo and lead sheet', async () => {
    const row = await song()
    const form = { v: 3, structures: { edited: { steps: ['a', 'a'] } } }
    await db.updateSong(row.uuid, each => {
      Object.assign(each, { key: 'E', tempo: 71, licence: '123', form })
    })
    await db.saveScore(scoreRecord(row.uuid, '<score-partwise/>', 'C'))
    const { uuid } = await copyAsVariant(db, row.uuid, 'Whole')
    expect(await db.getSong(uuid)).to.deep.include({ key: 'E', tempo: 71, licence: '123', form })
    expect(await db.getScore(uuid)).to.include({ xml: '<score-partwise/>', key: 'C' })
    // (the row keeps its own)
    expect(must(await db.getSong(row.uuid)).form).to.deep.equal(form)
    expect(await db.getScore(row.uuid)).to.include({ xml: '<score-partwise/>' })
  })

  it('checks a row that has a lead sheet against it again after each edit', async () => {
    const row = await song()
    const xml = writeMusicXml(
      melodyOf(null, [
        measure(1, ['C4:1:Ho-', 'D4:1:ly', 'E4:1:is', 'F4:1:the'], {
          section: 'VERSE',
          chords: [[0, 'C']],
        }),
        measure(2, ['G4:1:Lord', 'A4:1:God', 'B4:1:Al-', 'C5:1:mighty']),
      ])
    )
    await db.saveScore(scoreRecord(row.uuid, xml, 'C'))
    await editChart(db, row.uuid, chart('Holy is the Lord God Almighty!'))
    const found = must(must(await db.getSong(row.uuid)).detection) as { key: boolean }
    expect(found.key).to.equal(true)
    await editChart(db, row.uuid, chart().replace('{key: C}', '{key: E}'))
    expect((must(must(await db.getSong(row.uuid)).detection) as { key: boolean }).key).to.equal(
      false
    )
  })
})
