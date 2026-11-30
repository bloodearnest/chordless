import { expect } from '@open-wc/testing'
import {
  DEFAULT_WINDOW_LEVEL,
  MAX_WINDOW_LEVEL,
  WINDOW_LEVELS,
  WindowTuner,
  windowLevel,
} from '../src/js/setlist/window-tuner.ts'
import { LONG_FRAME_MS } from '../src/js/telemetry/frames.ts'

const LONG = LONG_FRAME_MS + 10
const SMOOTH = 17

function feed(tuner: WindowTuner, gap: number, times: number) {
  for (let i = 0; i < times; i++) tuner.observe(gap)
}

describe('the window levels', () => {
  it('keep more than they draw ahead, and widen from one level to the next', () => {
    for (const [i, level] of WINDOW_LEVELS.entries()) {
      expect(level.keep).to.be.greaterThan(level.ahead)
      if (i > 0)
        expect(level.ahead).to.be.greaterThan((WINDOW_LEVELS[i - 1] as { ahead: number }).ahead)
    }
  })

  it('start at the widest', () => {
    expect(DEFAULT_WINDOW_LEVEL).to.equal(MAX_WINDOW_LEVEL)
    expect(new WindowTuner(DEFAULT_WINDOW_LEVEL).level).to.equal(MAX_WINDOW_LEVEL)
  })

  it('are the tuner level when automatic, and the pinned one when pinned', () => {
    expect(windowLevel('auto', 1)).to.equal(WINDOW_LEVELS[1])
    expect(windowLevel(0, 2)).to.equal(WINDOW_LEVELS[0])
    expect(windowLevel('auto', 99)).to.equal(WINDOW_LEVELS[MAX_WINDOW_LEVEL])
    expect(windowLevel('auto', -3)).to.equal(WINDOW_LEVELS[0])
  })
})

describe('WindowTuner', () => {
  it('steps down when several of the last songs drawn took a long frame, and says so', () => {
    const changes: number[] = []
    const tuner = new WindowTuner(2, level => changes.push(level))
    feed(tuner, LONG, 2)
    expect(tuner.level).to.equal(2)
    expect(tuner.observe(LONG)).to.equal(true)
    expect(tuner.level).to.equal(1)
    expect(changes).to.deep.equal([1])
  })

  it('does not step down for long frames spread thinly among smooth ones', () => {
    const tuner = new WindowTuner(2)
    for (let i = 0; i < 5; i++) {
      tuner.observe(LONG)
      feed(tuner, SMOOTH, 9)
    }
    expect(tuner.level).to.equal(2)
  })

  it('steps down more than once, and stops at the narrowest', () => {
    const tuner = new WindowTuner(2)
    feed(tuner, LONG, 30)
    expect(tuner.level).to.equal(0)
  })

  it('widens after a long run of smooth songs, never past the widest', () => {
    const changes: number[] = []
    const tuner = new WindowTuner(0, level => changes.push(level))
    feed(tuner, SMOOTH, 59)
    expect(tuner.level).to.equal(0)
    feed(tuner, SMOOTH, 1)
    expect(tuner.level).to.equal(1)
    feed(tuner, SMOOTH, 500)
    expect(tuner.level).to.equal(MAX_WINDOW_LEVEL)
    expect(changes).to.deep.equal([1, 2])
  })

  it('asks for a longer run before widening again after it had to narrow', () => {
    const tuner = new WindowTuner(2)
    feed(tuner, LONG, 3)
    expect(tuner.level).to.equal(1)
    feed(tuner, SMOOTH, 60)
    expect(tuner.level).to.equal(1)
    feed(tuner, SMOOTH, 60)
    expect(tuner.level).to.equal(2)
  })

  it('counts a long frame against a run of smooth ones', () => {
    const tuner = new WindowTuner(0)
    feed(tuner, SMOOTH, 59)
    tuner.observe(LONG)
    feed(tuner, SMOOTH, 59)
    expect(tuner.level).to.equal(0)
  })

  it('takes a page that was in the background for a pause, not a slow frame', () => {
    const tuner = new WindowTuner(2)
    feed(tuner, 30_000, 10)
    expect(tuner.level).to.equal(2)
  })

  it('keeps a level it is given within the levels there are', () => {
    expect(new WindowTuner(9).level).to.equal(MAX_WINDOW_LEVEL)
    expect(new WindowTuner(-1).level).to.equal(0)
    expect(new WindowTuner(Number.NaN).level).to.equal(0)
  })
})
