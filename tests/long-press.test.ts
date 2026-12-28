import { expect } from '@open-wc/testing'
import { HOLD_MS, isTap, listenForLongPress } from '../src/js/long-press.ts'
import { installFakeTimers } from './test-helpers.ts'

const { describe, it, beforeEach, afterEach } = window

describe('a long press', () => {
  // (the hold is timed: the clock is the test's, so it is never too slow)
  let clock: ReturnType<typeof installFakeTimers>
  let root: HTMLElement
  let held: string[]
  let taps: number
  const on = (id: string) => root.querySelector(`#${id}`) as HTMLElement

  beforeEach(() => {
    clock = installFakeTimers({ date: true })
    root = document.createElement('div')
    root.innerHTML = '<span data-t id="word">grace</span><span id="plain">no</span>'
    document.body.append(root)
    held = []
    taps = 0
    root.addEventListener('click', event => {
      if (isTap(event)) taps++
      else held.push((event.target as HTMLElement).id)
    })
    listenForLongPress(root, event =>
      (event.target as HTMLElement).closest<HTMLElement>('[data-t]')
    )
  })
  afterEach(() => {
    root.remove()
    clock.uninstall()
  })

  const pointer = (type: string, init: PointerEventInit = {}, id = 'word') =>
    on(id).dispatchEvent(
      new PointerEvent(type, {
        bubbles: true,
        composed: true,
        cancelable: true,
        isPrimary: true,
        clientX: 10,
        clientY: 10,
        ...init,
      })
    )
  const mouse = (type: string, id = 'word', detail = 0) => {
    const event = new MouseEvent(type, { bubbles: true, cancelable: true, detail })
    on(id).dispatchEvent(event)
    return event
  }

  it('clicks what is held for long enough, still or nearly', async () => {
    pointer('pointerdown')
    pointer('pointermove', { clientX: 14 })
    await clock.tick(HOLD_MS - 50)
    expect(held).to.deep.equal([])
    await clock.tick(100)
    expect(held).to.deep.equal(['word'])
  })

  it('is none if let go early, moved, taken over by a scroll, or on what takes none', async () => {
    for (const end of ['pointerup', 'pointercancel']) {
      pointer('pointerdown')
      pointer(end)
      await clock.tick(HOLD_MS * 2)
    }
    pointer('pointerdown')
    pointer('pointermove', { clientX: 40 })
    await clock.tick(HOLD_MS * 2)
    pointer('pointerdown', {}, 'plain')
    await clock.tick(HOLD_MS * 2)
    expect(held).to.deep.equal([])
  })

  it('is given up for a second finger, and is not of the mouse’s other buttons', async () => {
    pointer('pointerdown')
    pointer('pointerdown', { isPrimary: false })
    await clock.tick(HOLD_MS * 2)
    pointer('pointerdown', { button: 2 })
    await clock.tick(HOLD_MS * 2)
    expect(held).to.deep.equal([])
  })

  it('swallows the click as it is let go, but not the next tap', async () => {
    pointer('pointerdown')
    await clock.tick(HOLD_MS + 50)
    pointer('pointerup')
    expect(mouse('click', 'word', 1).defaultPrevented).to.equal(true)
    // (nor what the keyboard clicks)
    mouse('click')
    expect(held).to.deep.equal(['word', 'word'])
    expect(taps).to.equal(0)
    pointer('pointerdown')
    pointer('pointerup')
    mouse('click', 'word', 1)
    expect(taps).to.equal(1)
  })

  it('is a right click too, and one press where a long touch asks for a menu as well', async () => {
    expect(mouse('contextmenu').defaultPrevented).to.equal(true)
    expect(mouse('contextmenu', 'plain').defaultPrevented).to.equal(false)
    expect(held).to.deep.equal(['word'])
    // after the timer
    pointer('pointerdown')
    await clock.tick(HOLD_MS + 50)
    mouse('contextmenu')
    expect(held).to.have.length(2)
    // and before it
    pointer('pointerdown')
    mouse('contextmenu')
    await clock.tick(HOLD_MS * 2)
    expect(held).to.have.length(3)
  })
})
