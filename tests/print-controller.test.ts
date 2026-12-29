import { expect } from '@open-wc/testing'
import type { PrintSong, SetlistPrint } from '../src/components/setlist-print.ts'
import { ChordProParser } from '../src/js/chart/parser.ts'
import { printSongs } from '../src/js/setlist/print-controller.ts'

const { describe, it, afterEach } = window

const song = (): PrintSong => ({
  songIndex: 0,
  title: 'One',
  author: '',
  meta: '',
  parsed: new ChordProParser().parse('{title: One}\n\n{comment: Verse}\n[G]Words'),
  capo: 0,
  tuning: null,
  pitch: null,
  annotations: null,
  cues: null,
  content: 'both',
  sheet: null,
  notice: [],
})

describe('printing the songs', () => {
  const realPrint = window.print
  afterEach(() => {
    window.print = realPrint
    for (const paper of document.querySelectorAll('setlist-print')) paper.remove()
  })

  it('puts only the newest paper in the page, so a print that never said it ended is not printed twice', async () => {
    window.print = () => {}
    const options = {
      mode: 'everything' as const,
      setlistName: 'S',
      resolve: () => ({ hideMode: 'none' as const, isCollapsed: false, isHidden: false }),
    }
    await printSongs([song()], options)
    await printSongs([song()], options)
    expect(document.querySelectorAll('setlist-print')).to.have.length(1)
  })

  it('sets the paper as the layout says: two columns in portrait unless it says otherwise', async () => {
    window.print = () => {}
    const options = {
      mode: 'everything' as const,
      setlistName: 'S',
      resolve: () => ({ hideMode: 'none' as const, isCollapsed: false, isHidden: false }),
    }
    await printSongs([song()], options)
    let paper = document.querySelector<SetlistPrint>('setlist-print')
    expect([paper?.landscape, paper?.columns]).to.deep.equal([false, 2])
    expect([paper?.hasAttribute('landscape'), paper?.getAttribute('columns')]).to.deep.equal([
      false,
      '2',
    ])

    await printSongs([song()], { ...options, layout: { landscape: true, columns: 2 } })
    paper = document.querySelector<SetlistPrint>('setlist-print')
    expect([paper?.landscape, paper?.columns]).to.deep.equal([true, 2])
    expect([paper?.hasAttribute('landscape'), paper?.getAttribute('columns')]).to.deep.equal([
      true,
      '2',
    ])
  })

  it('takes the paper out and says why when it could not be drawn', async () => {
    window.print = () => expect.fail('nothing is printed')
    let failure: unknown
    try {
      await printSongs([song()], {
        mode: 'as-set',
        setlistName: 'S',
        resolve: () => {
          throw new Error('no state')
        },
      })
    } catch (error) {
      failure = error
    }
    expect((failure as Error).message).to.equal('no state')
    expect(document.querySelector('setlist-print')).to.equal(null)
  })
})
