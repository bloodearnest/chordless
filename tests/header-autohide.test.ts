import { expect } from '@open-wc/testing'
import '../src/components/structure-viewer.ts'
import { autohideHeader } from '../src/js/setlist/header-autohide.ts'

describe('autohideHeader', () => {
  let root: HTMLElement
  let header: HTMLElement & { tucked: boolean }
  let section: HTMLElement
  let container: HTMLElement
  let abort: AbortController
  let phone: boolean
  let shown: boolean
  let realMatchMedia: typeof window.matchMedia
  let onMediaChange: (() => void) | undefined

  /** Scroll the section to a place, and let the page see it */
  const scrollTo = (top: number) => {
    section.scrollTop = top
    section.dispatchEvent(new Event('scroll'))
  }

  beforeEach(() => {
    root = document.createElement('div')
    container = document.createElement('div')
    container.className = 'song-container'
    section = document.createElement('div')
    section.className = 'section'
    section.style.cssText = 'height: 100px; overflow: auto'
    const content = document.createElement('div')
    content.style.height = '5000px'
    section.append(content)
    container.append(section)
    header = document.createElement('div') as unknown as HTMLElement & { tucked: boolean }
    header.style.height = '50px'
    header.tucked = false
    root.append(header, container)
    document.body.append(root)

    phone = true
    shown = true
    onMediaChange = undefined
    realMatchMedia = window.matchMedia
    window.matchMedia = (() => ({
      get matches() {
        return phone
      },
      addEventListener: (_type: string, listener: () => void) => {
        onMediaChange = listener
      },
    })) as unknown as typeof window.matchMedia

    abort = new AbortController()
    autohideHeader({
      header: header as never,
      root,
      songShown: () => shown,
      signal: abort.signal,
    })
  })

  afterEach(() => {
    abort.abort()
    root.remove()
    window.matchMedia = realMatchMedia
  })

  it('moves the header away with the scrolling, and back as it scrolls up', () => {
    scrollTo(20)
    expect(header.style.transform).to.equal('translateY(-20px)')
    expect(root.style.getPropertyValue('--header-height')).to.equal('50px')
    expect(header.tucked).to.equal(false)
    scrollTo(50)
    expect(header.style.transform).to.equal('translateY(-50px)')
    expect(header.tucked).to.equal(true)
    // (no further than its own height)
    scrollTo(200)
    expect(header.style.transform).to.equal('translateY(-50px)')
    scrollTo(180)
    expect(header.style.transform).to.equal('translateY(-30px)')
    expect(header.tucked).to.equal(false)
    scrollTo(160)
    expect(header.style.transform).to.equal('translateY(-10px)')
  })

  it('floats the header over the page on a phone only, and leaves room for it', () => {
    expect(header.hasAttribute('floating')).to.equal(true)
    expect(root.style.getPropertyValue('--header-height')).to.equal('50px')
    phone = false
    onMediaChange?.()
    expect(header.hasAttribute('floating')).to.equal(false)
    expect(root.style.getPropertyValue('--header-height')).to.equal('')
  })

  it('has the header all there at the top of the page', () => {
    scrollTo(200)
    scrollTo(0)
    expect(header.style.transform).to.equal('')
    expect(root.style.getPropertyValue('--header-height')).to.equal('50px')
  })

  it('shows the header again for a swipe to another song', () => {
    scrollTo(200)
    expect(header.tucked).to.equal(true)
    container.dispatchEvent(new Event('scroll'))
    expect(header.tucked).to.equal(false)
  })

  it('does not tuck the header away on the overview', () => {
    shown = false
    scrollTo(200)
    expect(header.tucked).to.equal(false)
  })

  it('does not tuck the header away on a wider screen', () => {
    phone = false
    scrollTo(200)
    expect(header.tucked).to.equal(false)
  })

  it('shows the header when the screen widens', () => {
    scrollTo(200)
    expect(header.tucked).to.equal(true)
    phone = false
    onMediaChange?.()
    expect(header.tucked).to.equal(false)
  })

  it('shows the header when the page goes', () => {
    scrollTo(200)
    abort.abort()
    expect(header.tucked).to.equal(false)
  })

  describe('and a song’s structure, in its corner', () => {
    /** One that reaches 130px down: with the header's 50px, it has 180px to go to be off the screen */
    const addStructure = async () => {
      const viewer = document.createElement('structure-viewer')
      viewer.entries = [{ code: 'C', name: 'Chorus', times: 1, index: 0 }]
      section.prepend(viewer)
      await viewer.updateComplete
      const nav = viewer.shadowRoot?.querySelector('nav') as HTMLElement
      nav.style.cssText = 'box-sizing: border-box; top: 10px; height: 120px'
      return viewer
    }

    it('goes up with the header and further, and comes back as the song scrolls up', async () => {
      const viewer = await addStructure()
      scrollTo(40)
      expect(viewer.style.transform).to.equal('translateY(-40px)')
      scrollTo(120)
      expect(header.tucked).to.equal(true)
      expect(viewer.style.transform).to.equal('translateY(-120px)')
      expect(viewer.tucked).to.equal(false)
      scrollTo(400)
      expect(viewer.style.transform).to.equal('translateY(-180px)')
      expect(viewer.tucked).to.equal(true)
      await viewer.updateComplete
      expect(getComputedStyle(viewer).visibility).to.equal('hidden')
      scrollTo(370)
      expect(viewer.style.transform).to.equal('translateY(-150px)')
      expect(viewer.tucked).to.equal(false)
      scrollTo(0)
      expect(viewer.style.transform).to.equal('')
    })

    it('is all there for a swipe to another song, and stays on a wider screen', async () => {
      const viewer = await addStructure()
      scrollTo(400)
      expect(viewer.tucked).to.equal(true)
      container.dispatchEvent(new Event('scroll'))
      expect([viewer.tucked, viewer.style.transform]).to.deep.equal([false, ''])
      scrollTo(800)
      expect(viewer.tucked).to.equal(true)
      phone = false
      onMediaChange?.()
      expect([viewer.tucked, viewer.style.transform]).to.deep.equal([false, ''])
      scrollTo(1200)
      expect(viewer.style.transform).to.equal('')
    })

    it('goes no way for one with nothing in it but the header’s', async () => {
      const viewer = await addStructure()
      viewer.entries = []
      await viewer.updateComplete
      scrollTo(400)
      expect(viewer.style.transform).to.equal('translateY(-50px)')
    })
  })

  it('takes no notice of scrolling that is not a song', () => {
    const other = document.createElement('div')
    root.append(other)
    other.dispatchEvent(new Event('scroll'))
    expect(header.tucked).to.equal(false)
  })
})
