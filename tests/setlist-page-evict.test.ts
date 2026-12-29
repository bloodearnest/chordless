/**
 * The setlist page takes songs away that are far from the one in view, waits for scrolling to stop
 * before it draws or takes any away, and asks for the layout to be checked when it opens and after the
 * first swipe (docs/LAZY_SONGS.md).
 */
import { expect } from '@open-wc/testing'
import { SCROLL_SETTLE_MS } from '../src/js/setlist/song-window.ts'
import { setScrollToTopOnSwipe } from '../src/js/settings/preferences.ts'
import { must, useSetlistPage } from './setlist-page-harness.ts'
import { waitUntil } from './test-helpers.ts'

const { describe, it } = window

describe('the setlist page keeps only the songs near the one in view', () => {
  const rig = useSetlistPage()

  /** The songs that have their chart in the page, by place */
  const drawn = () => [0, 1, 2, 3].filter(index => rig.page._songDrawn(index))
  const windowed = { windowed: true }
  const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))

  /** Give a song's section something to scroll, and scroll it */
  const scrollSong = (index: number, top: number) => {
    const section = must(rig.$<HTMLElement>(`#song-${index}`))
    // (no scroll anchoring: the song above the tall block renders after this, and would nudge the position)
    section.style.cssText = 'height: 100px; overflow-y: auto; overflow-anchor: none'
    const tall = document.createElement('div')
    tall.style.height = '2000px'
    section.append(tall)
    section.scrollTop = top
    return section
  }

  describe('taking songs away', () => {
    it('takes away the songs further from the one in view than are kept, and keeps their places in the row', async () => {
      await rig.open(4, {}, windowed)
      await rig.drawAll()
      expect(drawn()).to.deep.equal([0, 1, 2, 3])
      rig.page.drawing.keepRadius = 1

      void rig.page.drawing.around(0)
      await waitUntil(() => drawn().length === 2, 'the far songs to be taken away')

      expect(drawn()).to.deep.equal([0, 1])
      // (a place in the row each, with nothing in it: the row is as it was)
      expect(rig.$$('.section[id^="song-"]')).to.have.length(4)
      expect(must(rig.$('#song-3 .song-place')).children).to.have.length(0)
    })

    it('keeps where a song was scrolled to, and puts it back when the song is drawn again', async () => {
      setScrollToTopOnSwipe(false)
      try {
        await rig.open(4, {}, windowed)
        await rig.drawAll()
        scrollSong(3, 40)
        rig.page.drawing.keepRadius = 1
        void rig.page.drawing.around(0)
        await waitUntil(() => !rig.page._songDrawn(3), 'song 3 to be taken away')
        expect(rig.page.drawing.keptScrolls.get('song-3')).to.equal(40)
        // (and a page that is restored keeps it too)
        expect(rig.page.captureViewState()?.scrolls?.['song-3']).to.equal(40)

        await rig.page._drawSong(3)
        expect(rig.page.drawing.keptScrolls.has('song-3')).to.equal(false)
      } finally {
        setScrollToTopOnSwipe(true)
      }
    })

    it('keeps no place for a song when songs start at their top', async () => {
      setScrollToTopOnSwipe(true)
      await rig.open(4, {}, windowed)
      await rig.drawAll()
      scrollSong(3, 40)
      rig.page.drawing.keepRadius = 1
      void rig.page.drawing.around(0)
      await waitUntil(() => !rig.page._songDrawn(3), 'song 3 to be taken away')
      expect(rig.page.drawing.keptScrolls.has('song-3')).to.equal(false)
    })

    it('keeps a song shown as its lead sheet a little further out than lyrics, which would be engraved again', async () => {
      await rig.open(4, {}, windowed)
      await rig.drawAll()
      rig.page.applyMelodyMode = async () => {}
      rig.page._melodyOn.add(2)
      rig.page.drawing.keepRadius = 0
      void rig.page.drawing.around(0)
      await waitUntil(() => !rig.page._songDrawn(1), 'song 1 to be taken away')
      await rig.flush()
      await rig.flush()
      // (song 3 is further than the extra, song 2 is a lead sheet within it)
      expect(drawn()).to.deep.equal([0, 2])
    })

    it('takes away a song shown as its lead sheet that is well out of the way, and engraves it again when it is drawn again', async () => {
      await rig.open(4, {}, windowed)
      await rig.drawAll()
      const engraved: number[] = []
      rig.page.applyMelodyMode = async (index: number) => {
        engraved.push(index)
      }
      rig.page._melodyOn.add(3)
      rig.page.drawing.keepRadius = 0
      void rig.page.drawing.around(0)
      await waitUntil(() => !rig.page._songDrawn(3), 'song 3 to be taken away')
      // (it is still shown as its lead sheet: that is the song's, not what is drawn)
      expect(rig.page._melodyOn.has(3)).to.equal(true)
      await rig.page._drawSong(3)
      expect(engraved).to.include(3)
    })

    it('does not draw a lead sheet that was taken away when the pitch changes', async () => {
      await rig.open(4, {}, windowed)
      await waitUntil(() => drawn().length === 2)
      const engraved: number[] = []
      rig.page.applyMelodyMode = async (index: number) => {
        engraved.push(index)
      }
      rig.page._melodyOn.add(3)
      rig.page.instrument.changePitch('bb')
      rig.page.instrument.changePitch(null)
      expect(engraved).to.deep.equal([])
      expect(rig.page._songDrawn(3)).to.equal(false)
    })

    it('does not take away a song that is within the kept ones, so that going back does not draw it again', async () => {
      await rig.open(4, {}, windowed)
      await rig.drawAll()
      rig.page.drawing.keepRadius = 3
      void rig.page.drawing.around(0)
      await rig.flush()
      await rig.flush()
      expect(drawn()).to.deep.equal([0, 1, 2, 3])
    })

    it('forgets where songs were scrolled to when they are moved, which is by place', async () => {
      await rig.open(4, {}, windowed)
      await rig.drawAll()
      rig.page.drawing.keptScrolls.set('song-2', 30)
      await rig.page.moveSong(0, 1)
      expect(rig.page.drawing.keptScrolls.size).to.equal(0)
    })

    it('leaves alone a song that is not there, and one that is not drawn', async () => {
      await rig.open(4, {}, windowed)
      await waitUntil(() => drawn().length === 2)
      rig.page.drawing.takeAway(9)
      rig.page.drawing.takeAway(3)
      expect(drawn()).to.deep.equal([0, 1])
      expect(rig.$$('.section[id^="song-"]')).to.have.length(4)
    })

    it('says how many songs are drawn, for the report of the frames on each song', async () => {
      await rig.open(4, {}, windowed)
      await rig.drawAll()
      expect(rig.page.drawing.count()).to.equal(4)
    })
  })

  describe('while the page is being scrolled', () => {
    it('does not draw the songs to come until it has stopped for a moment', async () => {
      await rig.open(4, {}, windowed)
      await waitUntil(() => drawn().length === 2)
      // (song 1 is in view, as after a swipe: 2 and 3 are the ones to draw)
      window.dispatchEvent(new Event('scroll'))
      const scrolledAt = performance.now()
      void rig.page.drawing.around(1)
      await wait(SCROLL_SETTLE_MS / 2)
      expect(rig.page._songDrawn(2)).to.equal(false)

      await waitUntil(
        () => rig.page._songDrawn(2) && rig.page._songDrawn(3),
        'the songs to be drawn'
      )
      expect(performance.now() - scrolledAt).to.be.at.least(SCROLL_SETTLE_MS - 5)
    })

    it('goes on waiting while the scrolling goes on', async () => {
      await rig.open(4, {}, windowed)
      await waitUntil(() => drawn().length === 2)
      void rig.page.drawing.around(1)
      // (a scroll every 40 ms for a while: nothing is drawn in it)
      for (let tick = 0; tick < 8; tick++) {
        window.dispatchEvent(new Event('scroll'))
        await wait(40)
        expect(rig.page._songDrawn(2)).to.equal(false)
      }
      await waitUntil(() => rig.page._songDrawn(2), 'the song to be drawn once it stopped')
    })

    it('still draws the song to be shown at once, which is not to wait for', async () => {
      await rig.open(4, {}, windowed)
      await waitUntil(() => drawn().length === 2)
      window.dispatchEvent(new Event('scroll'))
      void rig.page.drawing.around(3)
      expect(rig.page._songDrawn(3)).to.equal(true)
    })

    it('takes songs away only when it has stopped too', async () => {
      await rig.open(4, {}, windowed)
      await rig.drawAll()
      rig.page.drawing.keepRadius = 1
      window.dispatchEvent(new Event('scroll'))
      void rig.page.drawing.around(0)
      await wait(SCROLL_SETTLE_MS / 2)
      expect(rig.page._songDrawn(3)).to.equal(true)
      await waitUntil(() => !rig.page._songDrawn(3), 'song 3 to be taken away once it stopped')
    })
  })

  describe('checking the layout', () => {
    /** The page's section observer, with its callback in hand, as the header's tests have it */
    function observed() {
      const callbacks: Array<(entries: unknown[]) => void> = []
      const RealObserver = window.IntersectionObserver
      window.IntersectionObserver = class {
        constructor(callback: (entries: unknown[]) => void) {
          callbacks.push(callback)
        }
        observe() {}
        disconnect() {}
      } as unknown as typeof IntersectionObserver
      try {
        rig.page.setupSectionObserver()
      } finally {
        window.IntersectionObserver = RealObserver
      }
      const [seen] = callbacks
      return (id: string) =>
        seen?.([{ isIntersecting: true, intersectionRatio: 1, target: { id } }])
    }

    it('is asked for after the first swipe, and no other', async () => {
      await rig.open(4, {}, windowed)
      const asked: string[] = []
      const layout = must(rig.page._layout)
      layout.checkSoon = reason => {
        asked.push(reason)
      }
      const swipeTo = observed()
      swipeTo('song-0')
      swipeTo('song-1')
      swipeTo('overview')
      expect(asked).to.deep.equal(['swipe'])
    })

    it('does not count a move the page makes as a swipe', async () => {
      await rig.open(4, {}, windowed)
      expect(rig.page._swipeChecked).to.equal(false)
      rig.page.showSong(2, true)
      expect(rig.page._swipeChecked).to.equal(false)
    })
  })

  describe('marks in the timeline of a recording', () => {
    /** What the page marked while `run` ran (console.timeStamp: Safari's Web Inspector shows them in a recording) */
    const marks = async (run: () => Promise<void> | void) => {
      const real = console.timeStamp
      const seen: string[] = []
      console.timeStamp = (label?: string) => {
        seen.push(String(label))
      }
      try {
        await run()
      } finally {
        console.timeStamp = real
      }
      return seen
    }

    it('says which song is in view, by its number in the setlist, and the overview', async () => {
      await rig.open(4, {}, windowed)
      const seen = await marks(() => {
        rig.page.showSong(2, true)
        rig.page.showOverview(true)
      })
      expect(seen).to.include('song 3')
      expect(seen).to.include('overview')
    })

    it('says which song is drawn and which is taken away, by number', async () => {
      await rig.open(4, {}, windowed)
      await waitUntil(() => drawn().length === 2)
      const seen = await marks(async () => {
        await rig.page._drawSong(3)
        rig.page.drawing.takeAway(3)
      })
      // (the report of the setlist having opened marks which view is shown, once the page has settled: on a slow machine, while this looks)
      expect(seen.filter(mark => mark !== 'overview')).to.deep.equal(['draw 4', 'drop 4'])
    })
  })
})
