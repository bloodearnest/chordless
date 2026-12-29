/** Adding a lead sheet to a song the library has (add-lead-sheet.ts): what is asked, what comes of the PDF, and what can go wrong */
import { expect, fixture, html } from '@open-wc/testing'
import type { AddLeadSheet } from '../src/components/add-lead-sheet.ts'
import '../src/components/add-lead-sheet.ts'
import type { SongRecord } from '../src/js/data-types.ts'
import { ChordlessDB, openSpace } from '../src/js/db.ts'
import { addChart } from '../src/js/library/song-add.ts'
import { LEAD_SHEET_SOURCE, SONGSELECT } from '../src/js/library/song-source.ts'
import type { Score } from '../src/js/score/score.ts'
import { createSpace, deleteSpace, setSpaceReadOnly, updateSpace } from '../src/js/spaces/space.ts'
import { must } from './must.ts'
import { measure, melodyOf } from './score-build.ts'
import { $, said, staging, waitFor, whileScoresCannotBeSaved } from './song-import-helpers.ts'
import { clearToasts, shownToast, suppressConsoleLogs } from './test-helpers.ts'

const { describe, it, beforeEach, afterEach } = window

suppressConsoleLogs()

const CHART = '{title: Alpha Song}\n{key: C}\n{ccli: 1234567}\n\n{comment: Verse 1}\n[C]Holy Lord'
const sung = melodyOf('Alpha Song', [
  measure(1, ['C4:2:Ho-', 'D4:2:ly'], { chords: [[0, 'C']], section: 'Verse 1' }),
  measure(2, ['E4:4:Lord'], { chords: [[0, 'C']] }),
])
/** One with a line long enough for a verse that says more to be a difference */
const longer = melodyOf('Alpha Song', [
  measure(1, ['C4:1:Ho-', 'D4:1:ly', 'E4:1:is', 'E4:1:the'], { section: 'Verse 1' }),
  measure(2, ['E4:1:Lord', 'E4:1:God', 'E4:1:Al-', 'E4:1:migh-']),
  measure(3, ['E4:4:ty']),
])
const silent = melodyOf('Alpha Song', [measure(1, ['r:4'])])
/** What the PDF says of itself: its title, and its CCLI number */
const words = (title: string, ccli = '1234567') => `${title}\n\nCCLI Song # ${ccli}\n`

describe('add-lead-sheet', () => {
  let spaceId: string
  let db: ChordlessDB
  let kept: unknown[][]

  beforeEach(async () => {
    kept = []
    const space = await createSpace(`Sheets ${crypto.randomUUID().slice(0, 8)}`)
    spaceId = space.id
    await updateSpace(spaceId, { server: { libraryId: 'lib-1', movedAt: '2026-01-01' } })
    db = await openSpace(spaceId)
  })
  afterEach(async () => {
    clearToasts()
    await setSpaceReadOnly(spaceId, false)
    await deleteSpace(spaceId)
  })

  const add = async (text = CHART, importSource = SONGSELECT): Promise<SongRecord> => {
    const { uuid } = must(
      await addChart(db, text, { variantLabel: 'Original', importSource, makeDefault: 'first' })
    )
    return must(await db.getSong(uuid))
  }

  /** The page for a song, with a stand-in for the Worker that reads `score` in a PDF that says `text` */
  async function open(uuid: string, score: Score | null = sung, text = words('Alpha Song')) {
    const element = await fixture<AddLeadSheet>(
      html`<add-lead-sheet song-uuid=${uuid}></add-lead-sheet>`
    )
    element.stage = staging({ text: () => text, read: async () => score }) as AddLeadSheet['stage']
    element.keep = async (_space, waiting) => {
      kept.push([...waiting].flat())
      waiting.clear()
    }
    await waitFor(() => $(element, 'h2, .back'))
    return element
  }

  function choose(element: AddLeadSheet) {
    const files = new DataTransfer()
    files.items.add(new File(['%PDF-1.4'], 'sheet.pdf', { type: 'application/pdf' }))
    const input = $(element, 'input[type="file"]')
    input.files = files.files
    input.dispatchEvent(new Event('change'))
  }

  it('puts the lead sheet beside the song’s chart, makes it the PDF of its version, and says what came of it', async () => {
    const song = await add()
    const element = await open(song.uuid)
    expect($(element, 'a.find').href).to.contain('1234567')
    choose(element)
    await waitFor(() => $(element, '.open'))
    expect(await said(element)).to.contain('Lead sheet added: Alpha Song')
    const versions = await db.getSongVariants(song.id)
    expect(versions).to.have.length(2)
    const sheet = must(versions.find(version => version.importSource !== SONGSELECT))
    expect(sheet.isDefault).to.equal(true)
    expect((await db.getScore(sheet.uuid))?.xml).to.contain('Lord')
    expect(kept).to.deep.equal([[sheet.uuid, 'stage-1']])
    expect($(element, '.make-default')).to.equal(null)
    expect($(element, '.back').getAttribute('href')).to.equal('/songs?no-lead-sheet')
    expect($(element, '.open').getAttribute('href')).to.equal(`/songs/${sheet.uuid}`)
  })

  it('knows a chart that says it is SongSelect’s, though the library says it came from a file', async () => {
    const licensed = `${CHART}\n\nCCLI Song # 1234567\n© 2020 A Publisher\nFor use solely with the SongSelect® Terms of Use. All rights reserved. www.ccli.com\nCCLI License # 471102`
    const song = await add(licensed, 'file')
    const element = await open(song.uuid)
    choose(element)
    await waitFor(() => $(element, '.open'))
    const sources = (await db.getSongVariants(song.id)).map(version => version.importSource)
    expect(sources).to.include(SONGSELECT)
  })

  it('leaves a person’s own chart the default, with a button to make the lead sheet that', async () => {
    const song = await add(CHART, 'manual')
    const element = await open(song.uuid)
    choose(element)
    await waitFor(() => $(element, '.make-default'))

    const sheet = must(
      (await db.getSongVariants(song.id)).find(version => version.uuid !== song.uuid)
    )

    // (when that cannot be saved, it says so, and can be tried again)
    const { getSong } = ChordlessDB.prototype
    ChordlessDB.prototype.getSong = async () => {
      throw new Error('disk full')
    }
    $(element, '.make-default').click()
    try {
      await waitFor(shownToast)
    } finally {
      ChordlessDB.prototype.getSong = getSong
    }
    expect($(element, '.make-default')).to.not.equal(null)
    void must(shownToast()?.action).run()
    await waitFor(() => !$(element, '.make-default'))
    expect((await db.getSong(sheet.uuid))?.isDefault).to.equal(true)
    expect((await db.getSong(song.uuid))?.isDefault).to.equal(false)
    await waitFor(() => kept.length === 2)
  })

  it('asks first about a PDF that says it is of another song, by its CCLI number or else its title', async () => {
    const song = await add()
    const element = await open(song.uuid, sung, words('Alpha Song', '7654321'))
    choose(element)
    await waitFor(() => $(element, '.anyway'))
    expect(await said(element)).to.contain('looks like it is for another song')
    expect(await db.getSongVariants(song.id)).to.have.length(1)
    $(element, '.anyway').click()
    await waitFor(() => $(element, '.open'))
    expect(await db.getSongVariants(song.id)).to.have.length(2)

    const noNumber = await add('{title: Beta Song}\n{key: C}\n\n[C]Holy Lord')
    const other = await open(noNumber.uuid)
    choose(other)
    await waitFor(() => $(other, '.anyway'))
    expect(await said(other)).to.contain('Alpha Song')
    other.stage = staging({
      text: () => words('Beta Song'),
      read: async () => sung,
    }) as AddLeadSheet['stage']
    choose(other)
    await waitFor(() => $(other, '.open'))
  })

  it('names a PDF that says nothing of itself by its file', async () => {
    const song = await add('{title: Beta Song}\n{key: C}\n\n[C]Holy Lord')
    const element = await open(song.uuid, sung, '')
    choose(element)
    await waitFor(() => $(element, '.anyway'))
    expect(await said(element)).to.contain('another song: sheet')
  })

  it('does nothing when no file was chosen', async () => {
    const song = await add()
    const element = await open(song.uuid)
    $(element, 'input[type="file"]').dispatchEvent(new Event('change'))
    expect(await said(element)).to.contain('Choose')
    expect(await db.getSongVariants(song.id)).to.have.length(1)
  })

  it('does not take a lead sheet in another key, says the two keys, and changes nothing', async () => {
    const moved = '{title: Moved}\n{key: D}\n\n{comment: Verse 1}\n[D]Holy [D]Lord'
    // (what it says of SongSelect would have been put right with it)
    const song = await add(moved, 'file')
    const element = await open(song.uuid, sung, words('Moved', ''))
    expect(await said(element)).to.contain('from SongSelect in D, the key of this song’s ChordPro')
    choose(element)
    await waitFor(() => $(element, '.keys'))
    expect(await said(element)).to.contain(
      'That lead sheet is in C, and this song’s ChordPro is in D.'
    )
    expect(await said(element)).to.contain('Or, to have the song in C, import both files in C.')
    expect($(element, '.keys a').getAttribute('href')).to.equal('/import-song')
    expect(await db.getSongVariants(song.id)).to.deep.equal([song])
    expect(kept).to.deep.equal([])

    // (and another can be chosen: one in its key is taken)
    const inD = melodyOf('Moved', [
      measure(1, ['D4:2:Ho-', 'E4:2:ly'], { chords: [[0, 'D']], section: 'Verse 1' }),
      measure(2, ['F#4:4:Lord'], { chords: [[0, 'D']] }),
    ])
    for (const each of inD.measures) each.fifths = 2
    element.stage = staging({
      text: () => words('Moved', ''),
      read: async () => inD,
    }) as AddLeadSheet['stage']
    choose(element)
    await waitFor(() => $(element, '.open'))
    expect(await db.getSongVariants(song.id)).to.have.length(2)
  })

  it('asks for the same key where the song’s chart does not say what it is in, and takes any', async () => {
    const song = await add('{title: Numbers}\n\n{comment: Verse 1}\nHoly Lord')
    const element = await open(song.uuid, sung, words('Numbers', ''))
    expect(await said(element)).to.contain('in the same key as this song’s ChordPro')
    choose(element)
    await waitFor(() => $(element, '.open'))
  })

  it('says how the lead sheet compares with the chart: the same, or not in some sections', async () => {
    const compared = async (text: string, score = sung) => {
      const song = await add(text)
      const element = await open(song.uuid, score, words(song.title, ''))
      choose(element)
      await waitFor(() => $(element, '.open'))
      return said(element)
    }
    expect(
      await compared('{title: Same}\n{key: C}\n\n{comment: Verse 1}\n[C]Holy [C]Lord')
    ).to.contain('The lead sheet matches the ChordPro chart.')
    const line = '[C]Holy is the [C]Lord God Almighty'
    const verse = [
      line,
      'Worthy is the Lamb who was slain for us all today',
      line,
      line,
      line,
      line,
    ]
    const text = `{title: Other}\n{key: C}\n\n{comment: Verse 1}\n${verse.join('\n')}`
    expect(await compared(text, longer)).to.contain('does not match the ChordPro chart in Verse 1')
  })

  it('knows a song that is only a lead sheet, and says so where the song cannot be read', async () => {
    const song = await add(CHART, LEAD_SHEET_SOURCE)
    expect(await said(await open(song.uuid))).to.contain('This song has a lead sheet.')

    const { getSongVariants } = ChordlessDB.prototype
    ChordlessDB.prototype.getSongVariants = async () => {
      throw new Error('disk error')
    }
    try {
      expect(await said(await open(song.uuid))).to.contain('This song is not on this device.')
    } finally {
      ChordlessDB.prototype.getSongVariants = getSongVariants
    }
  })

  it('says when the PDF has no melody, or not a note, and lets another be chosen', async () => {
    const song = await add()
    for (const score of [null, silent]) {
      const element = await open(song.uuid, score)
      choose(element)
      await waitFor(() => $(element, '[role="alert"]'))
      expect(await said(element)).to.contain('No melody could be read')
      expect($(element, 'input[type="file"]')).to.not.equal(null)
    }
    expect(await db.getSongVariants(song.id)).to.have.length(1)
  })

  it('says when the PDF could not be sent, or the lead sheet not be saved', async () => {
    const song = await add()
    const element = await open(song.uuid)
    const works = element.stage
    element.stage = async () => {
      throw new Error('too large')
    }
    choose(element)
    await waitFor(() => $(element, '[role="alert"]'))
    expect(await said(element)).to.contain('Could not add the lead sheet')

    element.stage = works
    await whileScoresCannotBeSaved(async () => {
      choose(element)
      // (the last failure is still shown until the page is drawn again: without this it is taken for the new one, and the lead sheet
      // is saved after all, in the middle of the next test)
      await element.updateComplete
      expect($(element, '[role="alert"]')).to.equal(null)
      await waitFor(
        () => $(element, '[role="alert"]')?.textContent === 'Could not add the lead sheet.'
      )
    })
    expect(kept).to.deep.equal([])
  })

  it('says when it is only on this device, with a way to try again', async () => {
    const song = await add()
    const element = await open(song.uuid)
    element.keep = async () => {
      throw new Error('server down')
    }
    choose(element)
    await waitFor(shownToast)
    expect($(element, '.open')).to.not.equal(null)
    expect(kept).to.deep.equal([])
  })

  it('has nothing to ask of a song that has one, is not here, or whose library takes none', async () => {
    const song = await add()
    const element = await open(song.uuid)
    choose(element)
    await waitFor(() => $(element, '.open'))
    const again = await open(song.uuid)
    expect(await said(again)).to.contain('This song has a lead sheet.')

    const missing = await open('no-such-song')
    expect(await said(missing)).to.contain('This song is not on this device.')

    const beta = await add('{title: Beta Song}\n{key: C}\n\n[C]Holy Lord')
    await setSpaceReadOnly(spaceId, true)
    const readOnly = await open(beta.uuid)
    expect(await said(readOnly)).to.contain('cannot be added')
    expect($(readOnly, 'input')).to.equal(null)
  })

  it('needs the network, and carries on when it is back', async () => {
    const song = await add()
    const element = await open(song.uuid)
    const online = Object.getOwnPropertyDescriptor(Navigator.prototype, 'onLine')
    try {
      Object.defineProperty(navigator, 'onLine', { configurable: true, value: false })
      window.dispatchEvent(new Event('offline'))
      await element.updateComplete
      expect($(element, 'input')).to.equal(null)
    } finally {
      if (online) Object.defineProperty(navigator, 'onLine', { ...online, configurable: true })
    }
    window.dispatchEvent(new Event('online'))
    await element.updateComplete
    expect($(element, 'input')).to.not.equal(null)
  })
})
