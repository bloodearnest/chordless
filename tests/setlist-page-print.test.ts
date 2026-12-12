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
import { t } from '../src/js/text.ts'
import { sampleRecord } from './score-sample.ts'
import { must, useSetlistPage } from './setlist-page-harness.ts'
import { shownToast, waitUntil } from './test-helpers.ts'

const { describe, it, afterEach } = window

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
  const paper = () => document.querySelector<SetlistPrint>('setlist-print')

  it('has a button on the overview only, which opens the dialog with the songs and which have a lead sheet', async () => {
    await rig.open(3)
    await rig.db.saveScore(sampleRecord(rig.songs[1].uuid, 'G'))
    const button = must($<HTMLElement>('#print-button'))
    expect(button.hidden).to.equal(false)
    rig.page.showSong(0, true)
    await rig.page.header.show(rig.page.songs[0], true)
    expect(button.hidden).to.equal(true)
    await rig.page.header.show(null, true)
    expect(button.hidden).to.equal(false)

    button.click()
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
})
