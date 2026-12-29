import { expect, fixture, html } from '@open-wc/testing'
import type { HelpTooltip } from '../src/components/help-tooltip.ts'
import {
  type SongVersionOpenEvent,
  type SongVersions,
  SongVersionsChangedEvent,
} from '../src/components/song-versions.ts'
import '../src/components/song-versions.ts'
import type { SongRecord } from '../src/js/data-types.ts'
import { ChordlessDB } from '../src/js/db.ts'
import { saveTextFix } from '../src/js/library/edited-chart.ts'
import { createSong } from '../src/js/library/song-add.ts'
import { writeMusicXml } from '../src/js/score/score-musicxml.ts'
import { readMusicXml } from '../src/js/score/score-musicxml-read.ts'
import { withFixes } from '../src/js/score/sheet-fixes.ts'
import { createSpace, deleteSpace, updateSpace } from '../src/js/spaces/space.ts'
import { hashText } from '../src/js/utils/hash.ts'
import { makeEntry, makeSetlist, makeSong } from './builders.ts'
import { must } from './must.ts'
import { addRedSky, RED_SKY } from './red-sky.ts'
import {
  A11Y,
  clearToasts,
  deleteDatabase,
  shownToast,
  suppressConsoleLogs,
  waitUntil,
} from './test-helpers.ts'

const { describe, it, beforeEach, afterEach } = window

suppressConsoleLogs()

describe('song-versions', () => {
  let db: ChordlessDB
  let dbName: string

  beforeEach(async () => {
    dbName = `versions-view-${crypto.randomUUID()}`
    db = new ChordlessDB(dbName)
    await db.init()
  })

  afterEach(async () => {
    clearToasts()
    must(db.db).close()
    await deleteDatabase(dbName)
  })

  const add = (uuid: string, overrides: Partial<SongRecord> = {}) =>
    db.saveSong({
      ...makeSong({
        uuid,
        id: 'ccli-1',
        ccliNumber: '1',
        title: 'Amazing',
        titleNormalized: 'amazing',
        variantLabel: 'Original',
        importDate: '2026-01-01',
        importUser: 'Jo',
        key: 'G',
        ...overrides,
      }),
    })

  async function show(songId = 'ccli-1') {
    const el = await fixture<SongVersions>(
      html`<song-versions .songId=${songId} .db=${db}></song-versions>`
    )
    // Its own load is not awaited by anything: one more, which reads the same, is (the versions
    // and the songs to merge are two reads, and waiting for the first is not waiting for both)
    await el._load()
    await el.updateComplete
    return el
  }
  const $ = (el: SongVersions, selector: string) =>
    el.shadowRoot?.querySelector(selector) as HTMLElement | null
  const all = (el: SongVersions, selector: string) =>
    [...(el.shadowRoot?.querySelectorAll(selector) ?? [])] as HTMLElement[]
  const text = (node: Element | null | undefined) => node?.textContent?.replace(/\s+/g, ' ').trim()
  const changed = (el: SongVersions) =>
    new Promise<void>(resolve =>
      el.addEventListener(SongVersionsChangedEvent.type, () => resolve(), { once: true })
    )

  describe('of a song with a chart whose lead sheet says the same', () => {
    beforeEach(async () => {
      await add('sheet', {
        importSource: 'songselect-lead-sheet',
        variantLabel: 'SongSelect Leadsheet',
        detection: { key: true, sections: [] },
      })
      await add('chart', { importSource: 'songselect', isDefault: false, variantOf: 'sheet' })
    })

    it('does not show the chart, unless it is the one that is open', async () => {
      const el = await show()
      expect(all(el, '.variant-name').map(text)).to.deep.equal(['Default SongSelect® Lead sheet'])
      // (what was stored for it is no name that anybody gave it)
      expect(all(el, '.label')).to.have.length(0)
      el.openUuid = 'chart'
      await el.updateComplete
      expect(all(el, '.variant-name').map(text)).to.deep.equal([
        'Default SongSelect® Lead sheet',
        'SongSelect® ChordPro',
      ])
    })

    it('deletes the song with both, counting the setlists of either', async () => {
      const plays = (songUuid: string) =>
        db.saveSetlist(
          makeSetlist({ id: songUuid, songs: [makeEntry({ songUuid, songId: 'ccli-1' })] })
        )
      await plays('sheet')
      await plays('chart')
      const el = await show()
      const button = must($(el, '.delete'))
      expect(text(button)).to.equal('Delete song')
      button.click()
      await waitUntil(() => $(el, '.confirm'), 'it asks')
      expect(text($(el, '.confirm'))).to.contain('2 setlists')
      const done = changed(el)
      $(el, '.confirm-delete')?.click()
      await done
      expect(await db.getAllSongs()).to.deep.equal([])
    })
  })

  it('says the CCLI number and the arranger each has of its own, and puts right a number it took from another', async () => {
    const chart = async (uuid: string, text: string, over: Partial<SongRecord> = {}) => {
      await db.saveChordPro({ id: `c-${uuid}`, content: text, contentHash: uuid } as never)
      return add(uuid, { chordproFileId: `c-${uuid}`, ...over })
    }
    const hymn = (ccli: string, by: string) =>
      `{title: Amazing}\n{ccli: ${ccli}}\n{artist: Arranged by ${by}}\n[G]Hi`
    await chart('one', hymn('1', 'A'), { isDefault: true, ccliNumber: '2' })
    await chart('two', hymn('2', 'B'), { isDefault: false, ccliNumber: '2', variantLabel: 'Two' })
    await chart('own', '{title: Amazing}\n[G]Ours', {
      isDefault: false,
      ccliNumber: null,
      variantLabel: 'Ours',
    })
    // (drawn while they are read: a version is never shown before what it has of its own)
    const early = await fixture<SongVersions>(
      html`<song-versions .songId=${'ccli-1'} .db=${db}></song-versions>`
    )
    await waitUntil(() => all(early, 'li').length === 3, 'They are not drawn')
    expect(all(early, '.own')).to.have.length(2)
    const el = await show()
    expect(all(el, '.own').map(text)).to.deep.equal([
      'CCLI 1 · Arranged by A',
      'CCLI 2 · Arranged by B',
    ])
    expect((await db.getSong('one'))?.ccliNumber).to.equal('1')
    expect((await db.getSong('two'))?.ccliNumber).to.equal('2')
    expect((await db.getSong('own'))?.ccliNumber).to.equal(null)

    // (the one with none of its own can be reported as either, by whoever may change the song)
    const select = () => $(el, '.report select') as HTMLSelectElement
    expect(all(el, '.report')).to.have.length(1)
    expect([...select().options].map(({ text }) => text)).to.deep.equal([
      '',
      'CCLI 1, arr. A',
      'CCLI 2, arr. B',
    ])
    expect(select().value, 'it is reported as none yet').to.equal('')
    select().value = '2'
    select().dispatchEvent(new Event('change'))
    await waitUntil(async () => (await db.getSong('own'))?.ccliNumber === '2', 'It was not changed')
    await waitUntil(() => all(el, '.own').length === 3, 'It does not say its number')
    expect(select().value).to.equal('2')
  })

  it('opens another version than the one open, where one can be opened', async () => {
    await add('a')
    await add('b', { isDefault: false, variantLabel: 'Acoustic' })
    const el = await show()
    expect(all(el, '.open')).to.have.length(0)
    el.openUuid = 'a'
    await el.updateComplete
    const [button, ...others] = all(el, '.open')
    expect(others).to.have.length(0)
    let opened = ''
    el.addEventListener('song-versions:open', event => {
      opened = (event as SongVersionOpenEvent).uuid
    })
    must(button).click()
    expect(opened).to.equal('b')
  })

  it('says what each version can be played as, and where it came from', async () => {
    const sheet = {
      uuid: 'sheet',
      xml: '<score-partwise/>',
      key: 'G',
      createdDate: 'c',
      modifiedDate: 'm',
      contentHash: 'h',
    }
    await add('chart', { importSource: 'songselect' })
    await add('lead', {
      importSource: 'songselect-lead-sheet',
      variantOf: 'chart',
      isDefault: false,
      variantLabel: 'SongSelect Leadsheet',
      generator: 1,
    })
    await add('mine', {
      importSource: 'manual',
      variantOf: 'chart',
      isDefault: false,
      variantLabel: 'Mine',
    })
    await db.saveScore({ ...sheet, uuid: 'lead' })
    const el = await show()
    const rows = all(el, 'li')
    const named = (label: string) => must(rows.find(row => text(row)?.includes(label)))
    // (it has no lead sheet of its own here: its bar grid and notation are off, with the reason)
    const off = (row: HTMLElement) => [...row.querySelectorAll<HTMLElement>('.view.off')]
    expect(off(named('SongSelect® ChordPro'))).to.have.length(2)
    expect(
      [...named('SongSelect® ChordPro').querySelectorAll<HelpTooltip>('help-tooltip')].map(
        tip => tip.message
      )
    ).to.deep.equal(['This variant has no lead sheet', 'This variant has no lead sheet'])
    expect(off(named('SongSelect® Lead sheet'))).to.have.length(0)
    expect(text(named('Mine'))).to.contain('Mine Based on SongSelect® ChordPro')
  })

  it('keeps the lead sheet views on where the lead sheet does not agree with the chart: that was settled at import, and it is not "matches lead sheet"', async () => {
    const score = {
      uuid: 'chart',
      xml: '<score-partwise/>',
      key: 'G',
      createdDate: 'c',
      modifiedDate: 'm',
      contentHash: 'h',
    }
    await add('chart', {
      importSource: 'songselect',
      detection: { key: true, sections: [{ label: 'Bridge', differences: 2 }] },
    })
    await db.saveScore(score)
    const el = await show()
    expect(all(el, '.view.off')).to.have.length(0)
    expect($(el, 'help-tooltip')).to.equal(null)
    expect(text($(el, 'li'))).to.contain('SongSelect')
    expect(text($(el, 'li'))).not.to.contain('Matches lead sheet')
    // (nor in another key: the sheet is drawn in the chart's)
    await db.updateSong('chart', song => {
      song.detection = { key: false, sections: [] }
    })
    await el._load()
    await el.updateComplete
    expect(all(el, '.view.off')).to.have.length(0)
  })

  it('shows the reason a view is off on a tap, where there is no hover', async () => {
    await add('chart', { importSource: 'songselect' })
    const el = await show()
    const tip = must($(el, 'help-tooltip')) as HelpTooltip
    const trigger = must(tip.shadowRoot?.querySelector<HTMLElement>('.trigger'))
    expect(tip.shadowRoot?.querySelector('.tooltip.visible')).to.equal(null)
    trigger.dispatchEvent(new PointerEvent('pointerdown', { pointerType: 'touch', bubbles: true }))
    await tip.updateComplete
    expect(tip.shadowRoot?.querySelector('.tooltip.visible')?.textContent).to.contain(
      'no lead sheet'
    )
  })

  it('says a SongSelect chart matches its lead sheet where the detector found no difference', async () => {
    await add('chart', {
      importSource: 'songselect',
      detection: { key: true, sections: [{ label: 'Verse', differences: 0 }] },
    })
    await db.saveScore({
      uuid: 'chart',
      xml: '<score-partwise/>',
      key: 'G',
      createdDate: 'c',
      modifiedDate: 'm',
      contentHash: 'h',
    })
    const el = await show()
    expect(text($(el, '.variant-name'))).to.equal('Default SongSelect® ChordPro Matches lead sheet')
    expect(all(el, '.view.off')).to.have.length(0)
  })

  it('shows nothing for a song that is not there', async () => {
    const el = await show('nothing')
    expect($(el, 'section')).to.equal(null)
  })

  it('lists the variants, the default first, with who imported them, and is accessible', async () => {
    await add('default', { importSource: 'songselect' })
    await add('variant', {
      isDefault: false,
      variantOf: 'default',
      variantLabel: 'Acoustic',
      key: null,
      importUser: null,
      // (downloaded: its date is not when it was made)
      libraryHash: 'hash',
    })
    const el = await show()
    const items = all(el, 'li')
    expect(items.map(item => text(item.querySelector('.variant-name')))).to.deep.equal([
      'Default SongSelect® ChordPro',
      'Acoustic Based on SongSelect® ChordPro',
    ])
    expect(text(items[0].querySelector('.origin'))).to.contain('Added by Jo on ')
    // (its tag says so)
    expect(text(items[0].querySelector('.origin'))).to.not.contain('SongSelect')
    expect(text(items[0].querySelector('.origin'))).to.contain('key G')
    expect(text(items[1].querySelector('.origin'))).to.contain('Not recorded who added it')
    await expect(el).to.be.accessible(A11Y)
  })

  it('says when each was last used, and lists the most recently used after the default', async () => {
    await add('default')
    await add('never', { isDefault: false, variantLabel: 'Never' })
    await add('gone', { isDefault: false, variantLabel: 'Gone' })
    await add('used', { isDefault: false, variantLabel: 'Used' })
    const on = (date: string, songUuid: string) =>
      db.saveSetlist(
        makeSetlist({ id: date, date, songs: [makeEntry({ songUuid, songId: 'ccli-1' })] })
      )
    await on('2020-01-05', 'used')
    // (what a deleted version was used for is not said of the default)
    await on('2020-02-02', 'gone')
    await db.updateSong('gone', song => {
      song.deletedAt = '2026-01-01'
    })
    const el = await show()
    const said = all(el, 'li').map(item => [
      text(item.querySelector('.label')),
      text(item.querySelector('.used'))?.replace(/\d+/, 'N'),
    ])
    expect(said).to.deep.equal([
      [undefined, 'Not used yet'],
      ['Used', 'Last used N years ago'],
      ['Never', 'Not used yet'],
    ])
  })

  it('makes a variant the default, and tells the page', async () => {
    await add('default')
    await add('variant', { isDefault: false, variantOf: 'default', variantLabel: 'Acoustic' })
    const el = await show()
    const done = changed(el)
    all(el, 'li')[1].querySelector<HTMLElement>('.make-default')?.click()
    await done
    await el.updateComplete
    expect(must(await db.getSong('variant')).isDefault).to.equal(true)
    expect(text(all(el, 'li')[0].querySelector('.label'))).to.equal('Acoustic')
    expect(all(el, '.make-default')).to.have.length(1)
  })

  it('renames a variant in place, or leaves it as it was on cancel', async () => {
    await add('only')
    const el = await show()
    $(el, '.rename')?.click()
    await el.updateComplete
    const input = $(el, 'input[name=name]') as HTMLInputElement
    expect(input.value).to.equal('')
    ;($(el, 'form button[type=button]') as HTMLElement).click()
    await el.updateComplete
    expect($(el, 'input[name=name]')).to.equal(null)

    $(el, '.rename')?.click()
    await el.updateComplete
    const typed = $(el, 'input[name=name]') as HTMLInputElement
    typed.value = 'Simon, acoustic'
    const done = changed(el)
    $(el, 'form')?.dispatchEvent(new Event('submit', { cancelable: true }))
    await done
    expect(must(await db.getSong('only')).variantLabel).to.equal('Simon, acoustic')
  })

  it('deletes a variant only after a second tap, offering to cancel, calling it Delete song when it is the only one', async () => {
    await add('default')
    const only = await show()
    expect(text(only.shadowRoot?.querySelector('.delete'))).to.equal('Delete song')

    await add('variant', { isDefault: false, variantOf: 'default' })
    const setlist = makeSetlist({ songs: [makeEntry({ songUuid: 'variant', songId: 'ccli-1' })] })
    await db.saveSetlist(setlist)
    const el = await show()
    all(el, 'li')[1].querySelector<HTMLElement>('.delete')?.click()
    await waitUntil(() => $(el, '.confirm'), 'the question, once the setlists have been counted')
    expect(text($(el, '.confirm'))).to.contain('is marked Deleted')
    ;($(el, '.confirm .btn:not(.primary)') as HTMLElement).click()
    await el.updateComplete
    expect($(el, '.confirm')).to.equal(null)
    expect(await db.getSong('variant')).to.not.equal(undefined)

    all(el, 'li')[1].querySelector<HTMLElement>('.delete')?.click()
    await waitUntil(() => $(el, '.confirm'), 'the question, once the setlists have been counted')
    const done = changed(el)
    must($(el, '.confirm-delete')).click()
    await done
    expect((await db.getSong('variant'))?.deletedAt).to.be.a('string')
    expect(must(await db.getSetlist(setlist.id)).songs[0].songUuid).to.equal('variant')
  })

  it('explains how a deleted default can be restored', async () => {
    await add('default')
    await add('variant', { isDefault: false, variantOf: 'default' })
    const el = await show()
    all(el, 'li')[0].querySelector<HTMLElement>('.delete')?.click()
    await waitUntil(() => $(el, '.confirm'), 'the question, once the setlists have been counted')
    expect(text($(el, '.confirm'))).to.contain('restore it from Deleted songs')
  })

  it('merges another song in as a variant, with the name typed', async () => {
    await add('official')
    await add('hand', {
      id: 'title-amazing',
      ccliNumber: null,
      title: 'amazing',
      variantLabel: 'Original',
    })
    await add('unrelated', {
      id: 'title-other',
      ccliNumber: null,
      title: 'Other',
      titleNormalized: 'other',
      variantLabel: 'Kings',
    })
    const el = await show()
    expect(all(el, 'select option').map(text)).to.deep.equal([
      'Choose a song',
      'amazing',
      'Other — Kings',
    ])
    expect(($(el, '.merge-button') as HTMLButtonElement).disabled).to.equal(true)
    const select = $(el, 'select') as HTMLSelectElement
    select.value = 'title-amazing'
    select.dispatchEvent(new Event('change'))
    await el.updateComplete
    ;($(el, 'input[name=label]') as HTMLInputElement).value = 'Simon'
    const done = changed(el)
    $(el, '.merge')?.dispatchEvent(new Event('submit', { cancelable: true }))
    await done
    await el.updateComplete
    expect(must(await db.getSong('hand')).variantOf).to.equal('official')
    expect(must(await db.getSong('hand')).variantLabel).to.equal('Simon')
    expect(all(el, 'li')).to.have.length(2)
  })

  it('has no merge when there is no other song, and offers a CCLI number to tell songs apart', async () => {
    await add('official')
    const el = await show()
    expect($(el, 'details')).to.equal(null)
    await add('other', { id: 'ccli-2', ccliNumber: '2', title: 'Other', titleNormalized: 'other' })
    await el._load()
    await el.updateComplete
    expect(all(el, 'select option').map(text)).to.include('Other (2)')
  })

  it('shows a toast, and changes nothing, when a change fails', async () => {
    await add('default')
    await add('variant', { isDefault: false, variantOf: 'default' })
    const el = await show()
    const real = db.saveChanges.bind(db)
    db.saveChanges = async () => {
      throw new Error('disk full')
    }
    try {
      all(el, 'li')[1].querySelector<HTMLElement>('.make-default')?.click()
      await new Promise(resolve => setTimeout(resolve, 50))
    } finally {
      db.saveChanges = real
    }
    expect(shownToast()?.message).to.contain("Couldn't make it the default")
    expect(must(await db.getSong('variant')).isDefault).to.equal(false)
  })

  it('uses the current space when no database is given', async () => {
    const el = await fixture<SongVersions>(
      html`<song-versions .songId=${'nothing-here'}></song-versions>`
    )
    await new Promise(resolve => setTimeout(resolve, 50))
    expect(el._variants).to.deep.equal([])
  })

  it('offers a song with several variants once, by its default', async () => {
    await add('official')
    const other = { id: 'title-other', ccliNumber: null, title: 'Other', titleNormalized: 'other' }
    await add('a1', { ...other, isDefault: false, variantLabel: 'First' })
    await add('a2', { ...other, isDefault: false, variantLabel: 'Second' })
    await add('z', { ...other, isDefault: true, variantLabel: 'Original' })
    const el = await show()
    expect(all(el, 'select option').map(text)).to.deep.equal(['Choose a song', 'Other'])
  })

  it('shows no name for a variant that nobody named, and starts its rename empty', async () => {
    await add('unnamed', { variantLabel: '', importSource: 'file' })
    const el = await show()
    expect(text($(el, '.variant-name'))).to.equal('Default ChordPro')
    $(el, '.rename')?.click()
    await el.updateComplete
    expect(($(el, 'input[name=name]') as HTMLInputElement).value).to.equal('')
  })

  describe('merging with the details one is missing', () => {
    async function addWithChart(uuid: string, text: string, overrides: Partial<SongRecord> = {}) {
      await db.saveChordPro({
        id: `chordpro-${uuid}`,
        content: text,
        contentHash: hashText(text),
        lastModified: 1,
      })
      await add(uuid, { chordproFileId: `chordpro-${uuid}`, ...overrides })
    }
    const textOf = async (uuid: string) =>
      must(await db.getChordPro(must(await db.getSong(uuid)).chordproFileId)).content

    async function merge(fill: boolean) {
      await addWithChart('official', '{title: Amazing}\n{artist: Keith Getty}\n[G]x')
      await addWithChart('hand', '{title: Amazing}\n[G]x', {
        id: 'title-amazing',
        ccliNumber: null,
        title: 'amazing',
      })
      const el = await show()
      const select = $(el, 'select') as HTMLSelectElement
      select.value = 'title-amazing'
      select.dispatchEvent(new Event('change'))
      await el.updateComplete
      const box = $(el, 'input[name=fill]') as HTMLInputElement
      expect(box.checked).to.equal(true)
      box.checked = fill
      const done = changed(el)
      $(el, '.merge')?.dispatchEvent(new Event('submit', { cancelable: true }))
      await done
    }

    it('fills them in, as it offers to by default', async () => {
      await merge(true)
      expect(await textOf('hand')).to.contain('{artist: Keith Getty}')
    })

    it('leaves the charts as they are when that is unticked', async () => {
      await merge(false)
      expect(await textOf('hand')).to.not.contain('artist')
    })
  })

  describe('deleting the only version, which is the song', () => {
    const entry = () => makeEntry({ songUuid: 'only', songId: 'ccli-1' })

    it('says how many setlists have it, and on confirming deletes it and says the song is gone', async () => {
      await add('only')
      await db.saveSetlist(makeSetlist({ id: 'one', songs: [entry()] }))
      await db.saveSetlist(makeSetlist({ id: 'two', songs: [entry()] }))
      const el = await show()
      $(el, '.delete')?.click()
      await waitUntil(() => $(el, '.confirm'), 'the question to be asked')
      await el.updateComplete
      expect(text($(el, '.confirm'))).to.contain('stays in the 2 setlists')
      let deleted: boolean | null = null
      el.addEventListener(
        SongVersionsChangedEvent.type,
        event => {
          deleted = (event as SongVersionsChangedEvent).songDeleted
        },
        { once: true }
      )
      $(el, '.confirm-delete')?.click()
      await waitUntil(() => deleted !== null, 'the song to be deleted')
      expect(deleted).to.equal(true)
      expect((await db.getSong('only'))?.deletedAt).to.be.a('string')
      expect(must(await db.getSetlist('one')).songs).to.have.length(1)
      expect($(el, 'section')).to.equal(null)
    })

    it('does not mention setlists when none has it, and says "it" for one', async () => {
      await add('only')
      const el = await show()
      $(el, '.delete')?.click()
      await waitUntil(() => $(el, '.confirm'), 'the question to be asked')
      await el.updateComplete
      expect(text($(el, '.confirm'))).to.not.contain('setlist')
      ;($(el, '.confirm .btn:not(.primary)') as HTMLElement).click()
      await el.updateComplete

      await db.saveSetlist(makeSetlist({ id: 'one', songs: [entry()] }))
      $(el, '.delete')?.click()
      await waitUntil(() => $(el, '.confirm'), 'the question to be asked')
      await el.updateComplete
      expect(text($(el, '.confirm'))).to.contain(
        'The chart stays in the setlist that uses it and is marked Deleted'
      )
    })

    it('says so, and keeps the song, when it cannot be deleted', async () => {
      await add('only')
      const el = await show()
      $(el, '.delete')?.click()
      await waitUntil(() => $(el, '.confirm'), 'the question to be asked')
      await el.updateComplete
      const real = db.setSongDeleted.bind(db)
      db.setSongDeleted = async () => {
        throw new Error('disk full')
      }
      try {
        $(el, '.confirm-delete')?.click()
        await waitUntil(() => shownToast(), 'the failure to be told')
      } finally {
        db.setSongDeleted = real
      }
      expect(shownToast()?.message).to.contain("Couldn't delete the song")
      expect(await db.getSong('only')).to.not.equal(undefined)
    })
  })

  describe('of a song that a person put right', () => {
    beforeEach(async () => {
      // (who may change its chart goes by its space)
      const { id } = await createSpace(`Fixed ${crypto.randomUUID().slice(0, 8)}`)
      must(db.db).close()
      await deleteDatabase(dbName)
      dbName = id
      db = new ChordlessDB(id)
      await db.init()
    })
    afterEach(() => deleteSpace(dbName))

    const chartOf = async (uuid: string) =>
      must(await db.getChordPro(must(await db.getSong(uuid)).chordproFileId))

    it('says so, and gives back the original, which can be undone', async () => {
      const typed = await createSong('{title: Typed}\n{key: G}\n[G]Wrods', {}, db)
      expect($(await show(typed.id), '.fixed'), 'one that nobody did').to.equal(null)
      await saveTextFix(db, typed.uuid, '{title: Typed}\n{key: G}\n[G]Words')

      const el = await show(typed.id)
      expect(text($(el, '.fixed'))).to.equal(
        'Mistakes in it have been fixed here. Go back to the original'
      )
      await expect(el).to.be.accessible(A11Y)
      let told = changed(el)
      must($(el, '.give-back')).click()
      await told
      expect((await chartOf(typed.uuid)).content).to.contain('Wrods')
      await waitUntil(() => !$(el, '.fixed'), 'the note to go')
      expect(shownToast()?.message).to.equal('Typed is as it first was.')

      told = changed(el)
      must(shownToast()?.action).run()
      await told
      expect(await chartOf(typed.uuid)).to.deep.include({
        content: '{title: Typed}\n{key: G}\n[G]Words',
        base: '{title: Typed}\n{key: G}\n[G]Wrods',
      })
      await waitUntil(() => $(el, '.fixed'), 'the note to be back')
    })

    it('gives nothing back for someone who only reads the library', async () => {
      const typed = await createSong('{title: Typed}\n{key: G}\n[G]Wrods', {}, db)
      await saveTextFix(db, typed.uuid, '{title: Typed}\n{key: G}\n[G]Words')
      await updateSpace(dbName, { team: { id: 't1', role: 'reader' } })
      const el = await show(typed.id)
      expect(text($(el, '.fixed'))).to.equal('Mistakes in it have been fixed here.')
      expect($(el, '.give-back')).to.equal(null)
    })

    it('says how many of the fixes no longer fit', async () => {
      const song = await addRedSky(db)
      const score = must(await db.getScore(song.uuid))
      const sheet = must(readMusicXml(score.xml))
      const none = { score: sheet, changes: { chords: [], words: [] } }
      await db.saveScore({ ...score, xml: writeMusicXml(withFixes(sheet, none, 2)) })
      const el = await show(song.id)
      expect(text($(el, '.fixed'))).to.contain(
        '2 fixes no longer fit, as the lead sheet has changed there.'
      )
      // (going back to the original is to be done with them)
      must($(el, '.give-back')).click()
      await waitUntil(() => !$(el, '.fixed'), 'the note to go')
      expect((await chartOf(song.uuid)).content).to.equal(RED_SKY)
    })

    it('says why, where the original cannot be given back, and leaves it as it was', async () => {
      const typed = await createSong('{title: Typed}\n{key: G}\n[G]Wrods', {}, db)
      await saveTextFix(db, typed.uuid, '{title: Typed}\n{key: G}\n[G]Words')
      const el = await show(typed.id)
      await db.updateSong(typed.uuid, stored => {
        stored.chordproFileId = 'gone'
      })
      must($(el, '.give-back')).click()
      await waitUntil(shownToast, 'it to be said')
      expect(shownToast()).to.include({
        message: 'Couldn’t go back to the original.',
        kind: 'error',
      })
      expect($(el, '.fixed')).to.not.equal(null)
    })
  })

  describe('in a Team', () => {
    let spaceId: string

    beforeEach(async () => {
      // (the song's own space decides what the person may do with it, not the one the app is in)
      const space = await createSpace(`Team ${crypto.randomUUID().slice(0, 8)}`)
      spaceId = space.id
      must(db.db).close()
      await deleteDatabase(dbName)
      dbName = spaceId
      db = new ChordlessDB(spaceId)
      await db.init()
    })

    afterEach(async () => {
      await deleteSpace(spaceId)
    })

    const asRole = async (role: 'owner' | 'admin' | 'writer' | 'reader') => {
      await updateSpace(spaceId, { team: { id: 't1', role } })
    }

    it('says that a change is to the church’s song, to those who may make one', async () => {
      await add('only')
      const said = async () => text($(await show(), '.library'))
      expect(await said(), 'the person’s own library').to.equal(undefined)
      await updateSpace(spaceId, { team: { id: 't1', role: 'writer', churchName: 'St Mark’s' } })
      expect(await said()).to.equal(
        'What you change here changes the song in the library, for everyone in St Mark’s.'
      )
      await asRole('reader')
      expect(await said()).to.equal(undefined)
    })

    it('leaves deleting a song to an admin, but not deleting one of its versions', async () => {
      await asRole('writer')
      await add('only')
      let el = await show()
      expect($(el, '.delete')).to.equal(null)
      expect(text($(el, '.only-admin'))).to.equal('Only an admin can delete a song.')

      await add('second', { isDefault: false, variantOf: 'only', variantLabel: 'Acoustic' })
      el = await show()
      expect(all(el, '.delete').length).to.equal(2)
      expect($(el, '.only-admin')).to.equal(null)
    })

    it('lets an admin delete a song', async () => {
      await asRole('admin')
      await add('only')
      const el = await show()
      expect($(el, '.delete')).to.not.equal(null)
      expect($(el, '.only-admin')).to.equal(null)
    })
  })
})
