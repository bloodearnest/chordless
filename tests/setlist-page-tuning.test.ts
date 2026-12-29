/**
 * How far ahead of the song in view the setlist page draws is pinned in Preferences, or tuned to the
 * device and kept for the next time (docs/LAZY_SONGS.md).
 */
import { expect } from '@open-wc/testing'
import { getLearnedWindowLevel } from '../src/js/settings/preferences.ts'
import { LONG_FRAME_MS } from '../src/js/telemetry/frames.ts'
import { useSetlistPage } from './setlist-page-harness.ts'
import { waitUntil } from './test-helpers.ts'

const { describe, it } = window

describe('the setlist page draws as far ahead as the device can', () => {
  const rig = useSetlistPage()

  const drawn = () => [0, 1, 2, 3].filter(index => rig.page._songDrawn(index))

  it('draws as many songs ahead of the overview as the pinned level says', async () => {
    await rig.open(4, {}, { windowed: true, window: 0 })
    await waitUntil(() => drawn().length === 1)
    expect(drawn()).to.deep.equal([0])
    await rig.open(4, {}, { windowed: true, window: 2 })
    await waitUntil(() => drawn().length === 3)
    expect(drawn()).to.deep.equal([0, 1, 2])
  })

  it('starts as wide as it goes, on a device it has not seen', async () => {
    await rig.open(4, {}, { windowed: true, window: 'auto' })
    expect(rig.page.drawing.tuner.level).to.equal(2)
    expect(rig.page.drawing.windowReport()).to.equal('auto:2')
    await waitUntil(() => drawn().length === 3)
  })

  it('narrows when songs are drawn in long frames, and keeps what it learned for the next setlist', async () => {
    await rig.open(4, {}, { windowed: true, window: 'auto' })
    for (let i = 0; i < 3; i++) rig.page.drawing.tuner.observe(LONG_FRAME_MS + 20)
    expect(rig.page.drawing.window()).to.deep.equal({ ahead: 2, keep: 4 })
    expect(getLearnedWindowLevel()).to.equal(1)
    // (a page opened later starts where this one got to)
    await rig.open(4, {}, { windowed: true, window: 'auto' })
    expect(rig.page.drawing.tuner.level).to.equal(1)
  })

  it('does not tune a window that is pinned, and does not change what it learned', async () => {
    await rig.open(4, {}, { windowed: true, window: 0 })
    expect(rig.page.drawing.window()).to.deep.equal({ ahead: 1, keep: 2 })
    expect(rig.page.drawing.windowReport()).to.equal('pinned:0')
    expect(getLearnedWindowLevel()).to.equal(2)
  })
})
