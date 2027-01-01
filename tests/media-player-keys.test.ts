import { expect } from '@open-wc/testing'
import '../src/components/media-player.ts'
import { SongChangeEvent } from '../src/js/app/app-events.ts'
import type { RuntimeSong } from '../src/js/setlist/runtime-songs.ts'
import { suppressConsoleLogs, waitUntil } from './test-helpers.ts'

const { describe, it, beforeEach, afterEach } = window

describe('the media player and the keyboard', () => {
  let player
  let button

  suppressConsoleLogs()

  beforeEach(async () => {
    button = document.createElement('button')
    button.textContent = 'A switch'
    player = document.createElement('media-player')
    document.body.append(button, player)
    await player.updateComplete
  })

  afterEach(() => {
    player.remove()
    button.remove()
  })

  /** Press a key on the button, and say whether anything cancelled it */
  function press(code) {
    const event = new KeyboardEvent('keydown', {
      code,
      key: code === 'Space' ? ' ' : code,
      bubbles: true,
      composed: true,
      cancelable: true,
    })
    button.dispatchEvent(event)
    return event.defaultPrevented
  }

  // Showing, the player takes Space. Hidden (off a setlist with nothing playing, or turned
  // off in the settings: both set display none), the keys are the focused button's
  for (const [state, display, taken] of [
    ['showing', '', true],
    ['hidden', 'none', false],
  ]) {
    it(`Space while the player is ${state}: ${taken ? 'taken' : 'left alone'}`, () => {
      player.style.display = display
      expect(press('Space')).to.equal(taken)
    })
  }

  it('Escape does not stop what plays: it leaves edit mode and closes menus', () => {
    let stopped = 0
    player._stop = async () => {
      stopped++
    }
    player._metronomeRunning = true
    expect(press('Escape')).to.equal(false)
    expect(stopped).to.equal(0)
  })

  it('leaves the keys to a modal dialog that is open', () => {
    const dialog = document.createElement('dialog')
    const inside = document.createElement('button')
    dialog.append(inside)
    document.body.append(dialog)
    dialog.showModal()
    try {
      for (const code of ['Space', 'Escape']) {
        const event = new KeyboardEvent('keydown', {
          code,
          bubbles: true,
          composed: true,
          cancelable: true,
        })
        inside.dispatchEvent(event)
        expect(event.defaultPrevented, code).to.equal(false)
      }
      expect(press('Space'), 'outside it').to.equal(true)
    } finally {
      dialog.close()
      dialog.remove()
    }
  })

  describe('Space', () => {
    let started
    let stopped

    beforeEach(() => {
      started = 0
      stopped = 0
      player._startSong = async () => {
        started++
      }
      player._stop = async () => {
        stopped++
      }
    })

    it('starts the song being viewed when nothing is playing', () => {
      press('Space')
      expect([started, stopped]).to.deep.equal([1, 0])
    })

    it('stops it while it plays', () => {
      player._isCurrentSongActive = () => true
      player._metronomeRunning = true
      press('Space')
      expect([started, stopped]).to.deep.equal([0, 1])
    })

    it('starts the song being viewed, rather than stopping, while another one plays', () => {
      player._isCurrentSongActive = () => false
      player._metronomeRunning = true
      press('Space')
      expect([started, stopped]).to.deep.equal([1, 0])
    })
  })

  describe('off a setlist', () => {
    let started
    let stopped

    beforeEach(() => {
      started = 0
      stopped = 0
      player._startSong = async () => {
        started++
      }
      player._stop = async () => {
        stopped++
      }
      document.body.dataset.view = 'songs'
    })

    afterEach(() => {
      delete document.body.dataset.view
    })

    it('Space stops what plays, even when the song it was started for is not the current one', () => {
      player._isCurrentSongActive = () => false
      player._metronomeRunning = true
      expect(press('Space')).to.equal(true)
      expect([started, stopped]).to.deep.equal([0, 1])
    })

    it('Space does not start anything', () => {
      press('Space')
      expect([started, stopped]).to.deep.equal([0, 0])
    })

    it('keeps the collapsed or expanded state it was in while something plays', async () => {
      player._activeSongId = 'a-song'
      for (const collapsed of [true, false]) {
        player._collapsed = collapsed
        await player.updateComplete
        expect(player.hasAttribute('active')).to.equal(true)
        expect(player.shadowRoot.querySelector('.deck').inert).to.equal(collapsed)
      }
    })
  })

  describe('the tab', () => {
    let started
    let stopped

    beforeEach(async () => {
      started = 0
      stopped = 0
      player._startSong = async () => {
        started++
      }
      player._stop = async () => {
        stopped++
      }
      player.currentKey = 'G'
      player._collapsed = true
      await player.updateComplete
    })

    const button = name => player.shadowRoot.querySelector(`.tab-button.${name}`)

    it('has play, stop and expand; play starts the song without expanding', async () => {
      expect(player.shadowRoot.querySelectorAll('.tab-button')).to.have.length(3)
      expect(button('play').disabled).to.equal(false)
      button('play').click()
      expect(started).to.equal(1)
      expect(player._collapsed).to.equal(true)
    })

    it('play is held down while the song in view plays, and up again for another', async () => {
      expect(button('play').classList.contains('held')).to.equal(false)
      player._metronomeRunning = true
      player._isCurrentSongActive = () => true
      await player.updateComplete
      expect(button('play').classList.contains('held')).to.equal(true)
      player._isCurrentSongActive = () => false
      player.requestUpdate()
      await player.updateComplete
      expect(button('play').classList.contains('held')).to.equal(false)
      expect(button('play').disabled).to.equal(false)
    })

    it('stop is disabled until something plays, then stops', async () => {
      expect(button('stop').disabled).to.equal(true)
      player._metronomeRunning = true
      await player.updateComplete
      button('stop').click()
      expect(stopped).to.equal(1)
    })

    it('expand opens the full player', async () => {
      button('expand').click()
      expect(player._collapsed).to.equal(false)
    })
  })

  it('catches up with the song the page already showed when it is loaded late', async () => {
    const song = { songId: 's1', title: 'A song', metadata: { key: 'G' } }
    const before = SongChangeEvent.latest
    SongChangeEvent.latest = new SongChangeEvent(song as unknown as RuntimeSong)
    const late = document.createElement('media-player')
    document.body.append(late)
    await late.updateComplete
    expect(late.currentKey).to.equal('G')
    expect(late._currentSongId).to.equal('s1')
    late.remove()
    SongChangeEvent.latest = before
  })

  it('has an active attribute only while a song is started', async () => {
    expect(player.isActive).to.equal(false)
    expect(player.hasAttribute('active')).to.equal(false)
    player._activeSongId = 'a-song'
    await player.updateComplete
    expect(player.isActive).to.equal(true)
    expect(player.hasAttribute('active')).to.equal(true)
    player._activeSongId = null
    await player.updateComplete
    expect(player.hasAttribute('active')).to.equal(false)
  })

  describe('the page under it', () => {
    let page

    // (Chai would try to print a DOM element that did not match, which is very slow)
    const describeHit = (element: Element | null) => element?.localName ?? 'nothing'

    afterEach(() => page?.remove())

    it('can be clicked beside the tab, and where the full player is once that is closed', async () => {
      page = document.createElement('button')
      page.textContent = 'Page'
      page.style.cssText = 'position: fixed; inset: 0; width: 100%; height: 100%; z-index: 1'
      document.body.append(page)
      player.style.cssText = 'position: fixed; bottom: 1rem; right: 0; z-index: 1000'
      const at = () => {
        const box = player.getBoundingClientRect()
        return describeHit(document.elementFromPoint(box.left - 40, box.top + box.height / 2))
      }
      player._collapsed = false
      await player.updateComplete
      await waitUntil(() => at() === 'media-player', 'the full player to be there')

      player._collapsed = true
      await player.updateComplete
      await waitUntil(() => at() === 'button', 'the page to be there')
      // (the tab slides in as the full player goes)
      const box = player.getBoundingClientRect()
      const onTab = () =>
        describeHit(document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2))
      await waitUntil(() => onTab() === 'media-player', 'the tab to be there')
    })
  })
})
