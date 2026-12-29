import { expect } from '@open-wc/testing'
import { getLive, goLive, isLiveSetlist, LiveChangeEvent, leaveLive } from '../src/js/sync/live.ts'

function heard(call: () => void): LiveChangeEvent['live'][] {
  const lives: LiveChangeEvent['live'][] = []
  const listener = (event: LiveChangeEvent) => lives.push(event.live)
  window.addEventListener(LiveChangeEvent.type, listener)
  try {
    call()
  } finally {
    window.removeEventListener(LiveChangeEvent.type, listener)
  }
  return lives
}

describe('the setlist that is open (live.ts)', () => {
  afterEach(() => leaveLive())

  it('is none until a setlist is opened', () => {
    expect(getLive()).to.equal(null)
  })

  it('is the setlist opened, and is said on window', () => {
    const lives = heard(() => goLive('/setlist/sunday', 'Sunday AM', 'space-1', 1000))
    expect(lives).to.deep.equal([
      { url: '/setlist/sunday', title: 'Sunday AM', spaceId: 'space-1', startedAt: 1000 },
    ])
    expect(getLive()).to.deep.equal(lives[0])
  })

  it('is not kept anywhere, so a reload starts with none', () => {
    goLive('/setlist/a', 'A')
    expect(localStorage.getItem('live_state')).to.equal(null)
  })

  it('is the last one opened', () => {
    goLive('/setlist/a', 'A')
    goLive('/setlist/b', 'B')
    expect(getLive()?.url).to.equal('/setlist/b')
  })

  it('says nothing when the same setlist is shown again', () => {
    const first = goLive('/setlist/a', 'A', 'space-1', 1)
    expect(heard(() => goLive('/setlist/a', 'A', 'space-1', 2))).to.deep.equal([])
    expect(getLive()).to.equal(first)
  })

  it('is said again when the same setlist is shown from another space', () => {
    goLive('/setlist/a', 'A', 'space-1', 1)
    expect(heard(() => goLive('/setlist/a', 'A', 'space-2', 2))).to.have.length(1)
    expect(getLive()?.spaceId).to.equal('space-2')
  })

  it('is left when the setlist is closed', () => {
    goLive('/setlist/a', 'A')
    expect(heard(() => leaveLive())).to.deep.equal([null])
    expect(getLive()).to.equal(null)
  })

  it('is not left by closing a setlist that was replaced meanwhile', () => {
    goLive('/setlist/a', 'A')
    goLive('/setlist/b', 'B')
    expect(heard(() => leaveLive('/setlist/a'))).to.deep.equal([])
    expect(getLive()?.url).to.equal('/setlist/b')
    expect(heard(() => leaveLive('/setlist/b/song/2'))).to.deep.equal([null])
  })

  it('has nothing to leave when none is open', () => {
    expect(heard(() => leaveLive())).to.deep.equal([])
  })

  describe('isLiveSetlist', () => {
    const live = { url: '/setlist/a', title: 'A', spaceId: 'space-1', startedAt: 1 }
    it('is the setlist and its songs', () => {
      expect(isLiveSetlist(live, '/setlist/a')).to.equal(true)
      expect(isLiveSetlist(live, '/setlist/a/song/3')).to.equal(true)
    })
    it('is not another, or none', () => {
      expect(isLiveSetlist(live, '/setlist/b')).to.equal(false)
      expect(isLiveSetlist(null, '/setlist/a')).to.equal(false)
    })
    it("ignores a share's key when comparing", () => {
      const share = { url: '/s/file1#key=abc', title: 'S', spaceId: null, startedAt: 1 }
      expect(isLiveSetlist(share, '/s/file1/song/2')).to.equal(true)
      expect(isLiveSetlist(share, '/s/file2')).to.equal(false)
    })
  })
})
