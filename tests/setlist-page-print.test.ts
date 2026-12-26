/**
 * Printing from the setlist page (docs/PRINTING.md): the button, the choices the dialog is given, and what is put on paper for
 * each choice. The paper itself is in setlist-print.test.ts, and the print window is the browser's (window.print is replaced).
 */

import { expect } from '@open-wc/testing'
import type { SetlistPrint } from '../src/components/setlist-print.ts'
import {
  PrintRequestEvent,
  type SetlistPrintDialog,
} from '../src/components/setlist-print-dialog.ts'
import type { SetlistShare } from '../src/components/setlist-share.ts'
import type { SharedChartAnnotation } from '../src/js/data-types.ts'
import { setCapoPreference } from '../src/js/preferences.ts'
import { t } from '../src/js/text.ts'
import { makeAnnotation, makeEntry, makeFormSection } from './builders.ts'
import { installFakeAuthWorker, sessionFor } from './fake-auth-worker.ts'
import { sampleRecord } from './score-sample.ts'
import { must, useSetlistPage } from './setlist-page-harness.ts'
import { shownToast, waitUntil } from './test-helpers.ts'

const { describe, it, beforeEach, afterEach } = window

describe('the setlist page: printing', () => {
  const rig = useSetlistPage()
  const { $ } = rig
  const realPrint = window.print
  let printed = 0

  afterEach(() => {
    window.print = realPrint
    for (const paper of document.querySelectorAll('setlist-print')) paper.remove()
  })

  function stubPrint(action: () => void = () => {}) {
    printed = 0
    window.print = () => {
      printed++
      action()
    }
  }
  const dialog = () => must($<SetlistPrintDialog>('#setlist-print-dialog'))
  /** Print, at the foot of the share dialog */
  const pressPrint = () =>
    must($('#setlist-share')?.shadowRoot?.querySelector<HTMLElement>('#print-button')).click()
  const paper = () => document.querySelector<SetlistPrint>('setlist-print')

  it('is offered in the share dialog, which closes, and opens the dialog with the songs and which have a lead sheet', async () => {
    await rig.open(3)
    await rig.db.saveScore(sampleRecord(rig.songs[1].uuid, 'G'))
    const share = must($<SetlistShare>('#setlist-share'))
    share.show()
    await share.updateComplete

    pressPrint()
    expect(must(share.shadowRoot?.querySelector('app-modal')).open).to.equal(false)
    expect(must(dialog().shadowRoot?.querySelector('app-modal')).open).to.equal(true)
    await waitUntil(() => dialog().choices.length === 3, 'the songs were offered')
    expect(dialog().choices.map(choice => choice.hasSheet)).to.deep.equal([false, true, false])
    expect(dialog().choices.map(choice => choice.songIndex)).to.deep.equal([0, 1, 2])
  })

  it('prints every song, in the choices’ modes, and takes the paper away after printing', async () => {
    await rig.open(3)
    await rig.db.saveScore(sampleRecord(rig.songs[1].uuid, 'G'))
    stubPrint()
    let seen: SetlistPrint | null = null
    window.print = () => {
      printed++
      seen = paper()
    }
    dialog().dispatchEvent(new PrintRequestEvent('everything', { 0: 'lyrics', 1: 'sheet' }))
    await waitUntil(() => printed === 1, 'it printed')
    const songs = must(seen as SetlistPrint | null).songs
    expect(songs.map(song => song.title)).to.deep.equal(['Alpha', 'Bravo', 'Charlie'])
    expect(songs.map(song => song.content)).to.deep.equal(['lyrics', 'sheet', 'both'])
    // (a song with a lead sheet, chosen as one, prints it; the others print their charts)
    expect(songs.map(song => Boolean(song.sheet))).to.deep.equal([false, true, false])
    expect(songs[0].meta).to.equal('Key - G | Tempo - 90 | Time - 4/4')
    expect(dialog().busy).to.equal(false)
    expect(paper()).to.not.equal(null)
    window.dispatchEvent(new Event('afterprint'))
    expect(paper()).to.equal(null)
  })

  it('as shown now prints a song as its lead sheet if the page shows it so, and not otherwise', async () => {
    await rig.open(2)
    await rig.db.saveScore(sampleRecord(rig.songs[0].uuid, 'G'))
    await rig.page.setMelodyMode(0, true)
    let seen: SetlistPrint | null = null
    stubPrint(() => {
      seen = paper()
    })
    dialog().dispatchEvent(new PrintRequestEvent('as-set', {}, true))
    await waitUntil(() => printed === 1, 'it printed')
    const paperSeen = must(seen as SetlistPrint | null)
    expect(paperSeen.mode).to.equal('as-set')
    expect(paperSeen.blackAndWhite).to.equal(true)
    expect(paperSeen.songs.map(song => Boolean(song.sheet))).to.deep.equal([true, false])
    // (a part is as the screen has it)
    expect(
      paperSeen.resolve?.(0, 0, document.createElement('song-section') as never).isHidden
    ).to.equal(false)
  })

  it('takes the song’s key, or its sheet’s, and no capo with the controls off', async () => {
    await rig.open(1)
    const host = rig.page._printHost()
    const [song] = rig.page.songs
    expect(host.sheetKey({ ...song, currentKey: undefined }, 'D')).to.equal('D')
    expect(host.sheetKey(song, 'D')).to.equal('G')
    expect(host.capo({ ...song, currentCapo: 0 })).to.equal(0)
    rig.page._capoEnabled = false
    expect(host.capo({ ...song, currentCapo: 3 })).to.equal(0)
    rig.page._capoEnabled = true
    expect(host.capo({ ...song, currentCapo: 3 })).to.equal(3)
  })

  it('prints only the songs that are chosen, with their place in the whole setlist', async () => {
    await rig.open(3)
    stubPrint()
    let seen: SetlistPrint | null = null
    window.print = () => {
      printed++
      seen = paper()
    }
    dialog().dispatchEvent(new PrintRequestEvent('everything', {}, false, false, { songs: [0, 2] }))
    await waitUntil(() => printed === 1, 'it printed')
    const songs = must(seen as SetlistPrint | null).songs
    expect(songs.map(song => song.title)).to.deep.equal(['Alpha', 'Charlie'])
    // (song 3 of 3, though it is the second page: the footer is the setlist's)
    expect(songs.map(song => [song.position, song.of])).to.deep.equal([
      [1, 3],
      [3, 3],
    ])
    expect(paper()?.renderRoot.querySelectorAll('.where')[1].textContent).to.contain('Song 3 of 3')
  })

  it('prints the order a leader set for a song under its title, and one with none without', async () => {
    await rig.open(2)
    const song = must(rig.page.songs[0])
    song.form = {
      v: 3,
      sections: [makeFormSection('v', 'Verse 1', 0), makeFormSection('c', 'Chorus', 1)],
      structures: { sheet: null, chart: { steps: ['v', 'c'] }, edited: null },
      default: { structure: 'chart', by: 'code' },
    }
    must(rig.root.querySelector('song-structure-dialog')).choose = async () => ({
      steps: ['v', 'c', 'c'],
      from: 'chart',
      edited: true,
    })
    await rig.page.chooseSongStructure(0)
    stubPrint()
    let seen: SetlistPrint | null = null
    window.print = () => {
      printed++
      seen = paper()
    }
    dialog().dispatchEvent(new PrintRequestEvent('as-set', {}, false, false))
    await waitUntil(() => printed === 1, 'it printed')
    const songs = must(seen as SetlistPrint | null).songs
    expect(songs.map(printedSong => printedSong.structure)).to.deep.equal(['V1 C×2', ''])
    expect(songs[0]?.parsed).to.equal(song.parsed)
  })

  it('prints the annotations the setlist has for a song, drawn with it', async () => {
    const first = rig.songs[0]
    await rig.open(0, {
      songs: [
        makeEntry({
          order: 0,
          songId: first.id,
          songUuid: first.uuid,
          key: 'G',
          annotations: [makeAnnotation('Twice through', { kind: 'song' }) as SharedChartAnnotation],
        }),
      ],
    })
    stubPrint()
    let seen: SetlistPrint | null = null
    window.print = () => {
      printed++
      seen = paper()
    }
    dialog().dispatchEvent(new PrintRequestEvent('everything', {}))
    await waitUntil(() => printed === 1, 'it printed')
    const [song] = must(seen as SetlistPrint | null).songs
    expect(song.annotations?.song.map(each => each.text)).to.deep.equal(['Twice through'])
    const drawn = paper()
      ?.renderRoot.querySelector('song-display')
      ?.shadowRoot?.querySelectorAll('.song-annotations .annotation')
    expect([...(drawn ?? [])].map(each => each.textContent?.trim())).to.deep.equal([
      'Twice through',
    ])
  })

  it('prints in the layout that was chosen: portrait and two columns unless it says otherwise', async () => {
    await rig.open(1)
    stubPrint()
    let seen: SetlistPrint | null = null
    window.print = () => {
      printed++
      seen = paper()
    }
    dialog().dispatchEvent(new PrintRequestEvent('everything', {}))
    await waitUntil(() => printed === 1, 'it printed')
    expect([
      must(seen as SetlistPrint | null).landscape,
      must(seen as SetlistPrint | null).columns,
    ]).to.deep.equal([false, 2])

    for (const old of document.querySelectorAll('setlist-print')) old.remove()
    dialog().dispatchEvent(
      new PrintRequestEvent('everything', {}, false, false, {
        layout: { landscape: true, columns: 2 },
      })
    )
    await waitUntil(() => printed === 2, 'it printed again')
    expect([
      must(seen as SetlistPrint | null).landscape,
      must(seen as SetlistPrint | null).columns,
    ]).to.deep.equal([true, 2])
  })

  describe('the capo', () => {
    const songsPrinted = async (options: { useCapo?: boolean }) => {
      let seen: SetlistPrint | null = null
      stubPrint(() => {
        seen = paper()
      })
      dialog().dispatchEvent(new PrintRequestEvent('everything', {}, false, false, options))
      await waitUntil(() => printed === 1, 'it printed')
      return must(seen as SetlistPrint | null).songs
    }

    it('is offered for a song that has one, and printed as played with it (the default) or as written in the key', async () => {
      setCapoPreference(true)
      await rig.open(2)
      rig.page.songs[0].currentCapo = 3
      pressPrint()
      await waitUntil(() => dialog().choices.length === 2, 'the songs were offered')
      expect(dialog().choices.map(choice => choice.capo)).to.deep.equal([3, 0])

      const withCapo = await songsPrinted({})
      expect(withCapo.map(song => song.capo)).to.deep.equal([3, 0])
      expect(withCapo[0].meta).to.contain('Capo - 3')

      for (const paper of document.querySelectorAll('setlist-print')) paper.remove()
      const written = await songsPrinted({ useCapo: false })
      expect(written.map(song => song.capo)).to.deep.equal([0, 0])
      expect(written[0].meta).to.not.contain('Capo')
    })

    it('is not offered where the capo controls are off, whatever a song has', async () => {
      setCapoPreference(false)
      try {
        await rig.open(2)
        rig.page.songs[0].currentCapo = 3
        pressPrint()
        await waitUntil(() => dialog().choices.length === 2, 'the songs were offered')
        expect(dialog().choices.map(choice => choice.capo)).to.deep.equal([0, 0])
      } finally {
        setCapoPreference(true)
      }
    })
  })

  it('says so when the pages could not be got ready, and prints nothing', async () => {
    await rig.open(1)
    stubPrint(() => {
      throw new Error('no printer')
    })
    dialog().dispatchEvent(new PrintRequestEvent('everything', {}))
    await waitUntil(() => shownToast() !== null, 'a toast')
    expect(shownToast()?.message).to.equal(t('toast-print-failed'))
    expect(paper()).to.equal(null)
    expect(dialog().busy).to.equal(false)
  })

  describe('on an iPhone or iPad’s home-screen app, which cannot print', () => {
    const IPHONE =
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1'
    const realFetch = window.fetch
    let uninstallWorker: () => void
    let made: Record<string, unknown>[]
    let answer: () => Response
    let shared: ShareData[]

    beforeEach(() => {
      Object.defineProperty(navigator, 'userAgent', { configurable: true, value: IPHONE })
      Object.defineProperty(navigator, 'standalone', { configurable: true, value: true })
      Object.defineProperty(navigator, 'canShare', { configurable: true, value: () => true })
      shared = []
      Object.defineProperty(navigator, 'share', {
        configurable: true,
        value: async (data: ShareData) => {
          shared.push(data)
        },
      })
      const auth = installFakeAuthWorker()
      uninstallWorker = auth.uninstall
      auth.worker.stored = {
        blob: '',
        metadata: { scope: '', session: sessionFor('access-1') },
        updated_at: new Date().toISOString(),
      }
      made = []
      answer = () => new Response('%PDF-1.4', { headers: { 'Content-Type': 'application/pdf' } })
      window.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
        if (new URL(String(input), location.href).pathname !== '/api/print/pdf')
          return realFetch(input, init)
        made.push(JSON.parse(String(init?.body)))
        return answer()
      }) as typeof fetch
    })

    afterEach(() => {
      window.fetch = realFetch
      uninstallWorker()
      for (const name of ['userAgent', 'standalone', 'canShare', 'share']) {
        // biome-ignore lint/performance/noDelete: the property was put on the navigator itself; the browser's own is behind it
        delete (navigator as unknown as Record<string, unknown>)[name]
      }
    })

    async function openDialog() {
      await rig.open(2)
      stubPrint()
      pressPrint()
      await waitUntil(() => dialog().choices.length === 2, 'the songs were offered')
    }

    it('has the Worker make the PDF, and shares it on the next tap, without printing', async () => {
      await openDialog()
      expect(dialog().pdfApp).to.equal(true)
      expect(dialog().pdfReady).to.equal(false)

      dialog().dispatchEvent(new PrintRequestEvent('everything', { 1: 'chords' }, true))
      await waitUntil(() => dialog().pdfReady, 'the PDF was made')
      expect(made).to.have.length(1)
      expect(made[0].blackAndWhite).to.equal(true)
      // (the layout goes to the Worker, which prints the page: portrait in two columns, unless it was chosen)
      expect([made[0].landscape, made[0].columns]).to.deep.equal([false, 2])
      const songs = made[0].songs as { title: string; content: string; sheet: unknown }[]
      expect(songs.map(song => song.title)).to.deep.equal(['Alpha', 'Bravo'])
      expect(songs.map(song => song.content)).to.deep.equal(['both', 'chords'])
      expect(dialog().busy).to.equal(false)
      expect(printed).to.equal(0)
      expect(shared).to.have.length(0)

      // (the second tap: the sheet has to be asked for by a tap of its own)
      dialog().dispatchEvent(new PrintRequestEvent('everything', { 1: 'chords' }, true, true))
      await waitUntil(() => shared.length === 1, 'the PDF was shared')
      expect(shared[0].files?.[0].type).to.equal('application/pdf')
      expect(made).to.have.length(1)
    })

    it('makes it again when the choices have changed, and says when it could not', async () => {
      await openDialog()
      dialog().dispatchEvent(new PrintRequestEvent('everything', {}, false))
      await waitUntil(() => dialog().pdfReady, 'the PDF was made')
      // (the dialog says the choices changed: it asks to make, not to share)
      dialog().pdfReady = false
      answer = () => Response.json({ error: 'Too many PDFs just now' }, { status: 429 })
      dialog().dispatchEvent(new PrintRequestEvent('everything', {}, false))
      await waitUntil(() => shownToast() !== null, 'a toast')
      expect(made).to.have.length(2)
      expect(shownToast()?.message).to.equal(t('toast-print-pdf-failed'))
      expect(shownToast()?.details).to.contain('Too many PDFs')
      expect(dialog().pdfReady).to.equal(false)
      expect(dialog().busy).to.equal(false)
    })

    it('says so when the share sheet could not be opened', async () => {
      await openDialog()
      dialog().dispatchEvent(new PrintRequestEvent('everything', {}, false))
      await waitUntil(() => dialog().pdfReady, 'the PDF was made')
      Object.defineProperty(navigator, 'share', {
        configurable: true,
        value: async () => {
          throw new DOMException('no tap', 'NotAllowedError')
        },
      })
      dialog().dispatchEvent(new PrintRequestEvent('everything', {}, false, true))
      await waitUntil(() => shownToast() !== null, 'a toast')
      expect(shownToast()?.message).to.equal(t('toast-print-failed'))
      // (the PDF is kept: another tap tries again)
      expect(dialog().pdfReady).to.equal(true)
    })
  })
})
