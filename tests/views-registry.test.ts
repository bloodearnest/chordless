import { expect } from '@open-wc/testing'
import type { Route } from '../src/js/app/router.ts'
import { ROUTE_NAMES } from '../src/js/app/router.ts'
import { views } from '../src/js/views/registry.ts'

const { describe, it } = window

describe('the views of the app shell', () => {
  it('has a view for each route, and no others', () => {
    expect(Object.keys(views).sort()).to.deep.equal([...ROUTE_NAMES].sort())
  })

  it('makes the element for a route by loading its module', async function () {
    // (every view's module, and so most of the app, loaded for the first time: slow under load)
    this.timeout(10000)
    const tags: Record<string, string> = {}
    for (const name of ROUTE_NAMES) {
      const element = await views[name].load({ name } as Route)
      tags[name] = element.localName
      expect(customElements.get(element.localName), name).to.be.ok
    }
    expect(tags.setlist).to.equal('setlist-view')
    expect(tags.songs).to.equal('library-view')
    expect(tags['not-found']).to.equal('not-found-view')
  })

  it('titles each page, except the home page, which is the app’s own', () => {
    for (const name of ROUTE_NAMES) {
      const title = views[name].title?.({ name } as Route)
      if (name === 'home') expect(title).to.equal(undefined)
      else expect(title, name).to.match(/ - Chordless$/)
    }
  })

  it('keeps the setlist view for moves within a setlist, and not to another', () => {
    const setlist = (setlistId: string, songIndex = -1) =>
      ({ name: 'setlist', setlistId, songIndex }) as Route
    const same = views.setlist.sameView
    expect(same?.(setlist('a'), setlist('a', 2))).to.equal(true)
    expect(same?.(setlist('a'), setlist('b'))).to.equal(false)
    expect(same?.({ name: 'home' }, setlist('a'))).to.equal(false)
    expect(same?.(setlist('a'), { name: 'home' })).to.equal(false)
  })

  it('makes a new home view to show what was shared, and back', () => {
    const same = views.home.sameView
    expect(same?.({ name: 'home' }, { name: 'home' })).to.equal(true)
    expect(same?.({ name: 'home' }, { name: 'home', shared: true })).to.equal(false)
    expect(same?.({ name: 'home', shared: true }, { name: 'home' })).to.equal(false)
  })

  it('keeps the shared setlist view for moves within a share, and not to another', () => {
    const share = (fileId: string, songIndex = -1) =>
      ({ name: 'share', fileId, songIndex }) as Route
    const same = views.share.sameView
    expect(same?.(share('a'), share('a', 2))).to.equal(true)
    expect(same?.(share('a'), share('b'))).to.equal(false)
    expect(same?.({ name: 'home' }, share('a'))).to.equal(false)
    expect(same?.(share('a'), { name: 'home' })).to.equal(false)
  })
})

describe('the about page', () => {
  it('shows the church administration page', async () => {
    const element = await views.churches.load({ name: 'churches' } as Route)
    document.body.append(element)
    await (element as unknown as { updateComplete: Promise<unknown> }).updateComplete
    expect(element.querySelector('church-console')).to.exist
    element.remove()
  })
  it('shows the app’s name and what it is, and the policies', async () => {
    const element = await views.about.load({ name: 'about' } as Route)
    document.body.append(element)
    await (element as unknown as { updateComplete: Promise<unknown> }).updateComplete
    expect(
      element.querySelector('about-chordless')?.shadowRoot?.querySelector('#about-blurb')
        ?.textContent
    ).to.contain('Chordless shows the lyrics')
    expect(element.querySelector('device-status')).to.equal(null)
    expect(
      Array.from(element.querySelectorAll('a'), link => link.getAttribute('href'))
    ).to.deep.equal(['/contact', '/privacy.html', '/terms.html', '/licences.html'])
    element.remove()
  })
})

describe('the this device page', () => {
  it('shows how the app is here, with a way to About and to help', async () => {
    const element = await views.device.load({ name: 'device' } as Route)
    document.body.append(element)
    await (element as unknown as { updateComplete: Promise<unknown> }).updateComplete
    expect(element.querySelector('device-status')).to.not.equal(null)
    expect(
      Array.from(element.querySelectorAll('a'), link => link.getAttribute('href'))
    ).to.deep.equal(['/about', '/contact', '/privacy.html', '/terms.html', '/ios-debugging.html'])
    element.remove()
  })
})

describe('the contact page', () => {
  it('has the contact panel, and the policies', async () => {
    const element = await views.contact.load({ name: 'contact' } as Route)
    document.body.append(element)
    await (element as unknown as { updateComplete: Promise<unknown> }).updateComplete
    expect(element.querySelector('app-contact')).to.not.equal(null)
    expect(
      Array.from(element.querySelectorAll('main > p a'), link => link.getAttribute('href'))
    ).to.deep.equal(['/privacy.html', '/terms.html'])
    element.remove()
  })
})

describe('the speed test page', () => {
  it('has the speed test, and is titled', async () => {
    const element = await views['speed-test'].load({ name: 'speed-test' } as Route)
    document.body.append(element)
    await (element as unknown as { updateComplete: Promise<unknown> }).updateComplete
    expect(element.querySelector('app-speed-test')).to.not.equal(null)
    expect(views['speed-test'].title?.({ name: 'speed-test' } as Route)).to.equal(
      'Speed test - Chordless'
    )
    element.remove()
  })
})

describe('the Downloads test page', () => {
  it('has the Downloads test, and is titled', async () => {
    const element = await views['downloads-test'].load({ name: 'downloads-test' } as Route)
    document.body.append(element)
    await (element as unknown as { updateComplete: Promise<unknown> }).updateComplete
    expect(element.querySelector('app-downloads-test')).to.not.equal(null)
    expect(views['downloads-test'].title?.({ name: 'downloads-test' } as Route)).to.equal(
      'Downloads test - Chordless'
    )
    element.remove()
  })
})
