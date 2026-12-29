import { expect } from '@open-wc/testing'
import '../src/components/app-header.ts'
import '../src/components/nav-menu.ts'
import {
  MenuBackClickEvent,
  MenuOverviewClickEvent,
  MenuSongClickEvent,
} from '../src/components/nav-menu.ts'
import { AppUpdateChangeEvent, appUpdate } from '../src/js/app/app-update.ts'
import { setRouter } from '../src/js/app/navigation.ts'
import { provideRoute } from '../src/js/app/route-context.ts'
import { WaitingImportsEvent } from '../src/js/import/waiting-imports.ts'
import { A11Y, settle, waitUntil } from './test-helpers.ts'

const { describe, it, afterEach } = window

describe('nav-menu', () => {
  let container

  async function setUp(markup) {
    container = document.createElement('div')
    container.innerHTML = markup
    document.body.appendChild(container)
    const menu = container.querySelector('nav-menu')
    await menu.updateComplete
    return menu
  }

  /** Let the dialog's close event, and the renders it causes, run */

  afterEach(() => container?.remove())

  it('lists Account and Teams before the Media Player, after Preferences', async () => {
    const menu = await setUp(`
      <button id="menu-button">Menu</button>
      <nav-menu for="menu-button"></nav-menu>
    `)
    const labels = [...menu.shadowRoot.querySelectorAll('.nav-menu-item')].map(item =>
      item.textContent.trim()
    )
    const at = (label: string) => labels.findIndex(each => each.startsWith(label))
    expect(at('Preferences')).to.be.greaterThan(-1)
    expect(at('Account and Teams')).to.equal(at('Preferences') + 1)
    expect(at('Media Player')).to.equal(at('Account and Teams') + 1)
  })

  it('has a Help item only on a page that has help, and it opens that help', async () => {
    const menu = await setUp(`
      <button id="menu-button">Menu</button>
      <nav-menu for="menu-button"></nav-menu>
    `)
    const helpItem = () =>
      [...menu.shadowRoot.querySelectorAll('.nav-menu-item')].find(item =>
        item.textContent.trim().startsWith('Help')
      )
    provideRoute({ name: 'about' })
    await settle()
    expect(helpItem()).to.equal(undefined)

    provideRoute({ name: 'songs' })
    await settle()
    container.querySelector('#menu-button').click()
    await settle()
    helpItem().click()
    await waitUntil(() =>
      menu.shadowRoot.querySelector('app-help')?.shadowRoot?.textContent.includes('Finding a song')
    )
    // (the menu opens it a frame after closing itself)
    await waitUntil(
      () => menu.shadowRoot.querySelector('app-modal[heading="Song Library"]').open,
      'the help opens'
    )
    menu.shadowRoot.querySelector('app-modal[heading="Song Library"]').close()
    provideRoute(null)
  })

  it('follows a link in the help: Preferences opens over the page, other links go where they go', async () => {
    const menu = await setUp(`
      <button id="menu-button">Menu</button>
      <nav-menu for="menu-button"></nav-menu>
    `)
    provideRoute({ name: 'songs' })
    await settle()
    container.querySelector('#menu-button').click()
    await settle()
    const helpButton = [...menu.shadowRoot.querySelectorAll('.nav-menu-item')].find(item =>
      item.textContent.trim().startsWith('Help')
    )
    helpButton.click()
    const modal = () => menu.shadowRoot.querySelector('app-modal[heading="Song Library"]')
    await waitUntil(() => modal()?.open)
    const preferences = () => menu.shadowRoot.querySelector('app-modal[heading="Preferences"]')

    // Not a link: the help stays
    modal().querySelector('app-help').shadowRoot.querySelector('.text').click()
    expect(modal().open).to.equal(true)

    // A link to Preferences: the help gives way to the Preferences modal, and the page is not left
    const link = modal()
      .querySelector('app-help')
      .shadowRoot.querySelector('a[href="/preferences"]')
    const click = new MouseEvent('click', { bubbles: true, composed: true, cancelable: true })
    link.dispatchEvent(click)
    expect(click.defaultPrevented).to.equal(true)
    expect(modal().open).to.equal(false)
    await waitUntil(() => preferences()?.open)
    preferences().close()

    // Any other link is the router's: the help closes, and the click is left alone
    container.querySelector('#menu-button').click()
    await settle()
    ;[...menu.shadowRoot.querySelectorAll('.nav-menu-item')]
      .find(item => item.textContent.trim().startsWith('Help'))
      .click()
    await waitUntil(() => modal()?.open)
    const other = document.createElement('a')
    other.href = '/songs'
    other.addEventListener('click', event => event.preventDefault())
    modal().append(other)
    other.click()
    expect(modal().open).to.equal(false)
    provideRoute(null)
  })

  it('closes when the route changes, as it outlives the views', async () => {
    const menu = await setUp(`
      <button id="menu-button">Menu</button>
      <nav-menu for="menu-button"></nav-menu>
    `)
    container.querySelector('#menu-button').click()
    await settle()
    expect(menu.isOpen()).to.equal(true)

    provideRoute({ name: 'songs' })
    await settle()
    expect(menu.isOpen()).to.equal(false)
    provideRoute(null)
  })

  it('stays open for a move within the view, which the user may be in the middle of', async () => {
    const menu = await setUp(`
      <button id="menu-button">Menu</button>
      <nav-menu for="menu-button"></nav-menu>
    `)
    provideRoute({ name: 'songs' })
    container.querySelector('#menu-button').click()
    await settle()
    expect(menu.isOpen()).to.equal(true)

    provideRoute({ name: 'songs', search: 'grace' })
    await settle()
    expect(menu.isOpen()).to.equal(true)

    provideRoute({ name: 'account' })
    await settle()
    expect(menu.isOpen()).to.equal(false)
    provideRoute(null)
  })

  it('closes when one of its links is chosen, even to where it already is', async () => {
    const menu = await setUp(`
      <button id="menu-button">Menu</button>
      <nav-menu for="menu-button"></nav-menu>
    `)
    container.querySelector('#menu-button').click()
    await settle()
    expect(menu.isOpen()).to.equal(true)

    const link = menu.shadowRoot.querySelector('a.nav-menu-item')
    link.addEventListener('click', event => event.preventDefault(), { once: true })
    link.click()
    await settle()
    expect(menu.isOpen()).to.equal(false)
  })

  it('opens and closes from the button named by for', async () => {
    const menu = await setUp(`
      <button id="menu-button" style="position: fixed; top: 10px; left: 20px; height: 30px">Menu</button>
      <nav-menu for="menu-button"></nav-menu>
    `)
    const button = container.querySelector('#menu-button')

    button.click()
    await settle()
    expect(menu.isOpen()).to.equal(true)
    expect(menu.dialog.style.top).to.equal('44px') // 4px below the button
    expect(menu.dialog.style.left).to.equal('20px')

    button.click()
    await settle()
    expect(menu.isOpen()).to.equal(false)
  })

  it('ignores clicks elsewhere while closed', async () => {
    const menu = await setUp(`
      <button id="menu-button">Menu</button>
      <button id="other">Other</button>
      <nav-menu for="menu-button"></nav-menu>
    `)
    container.querySelector('#other').click()
    await settle()
    expect(menu.isOpen()).to.equal(false)
  })

  it('renders the preferences only once they are opened', async () => {
    const menu = await setUp('<nav-menu></nav-menu>')
    expect(menu.shadowRoot.querySelector('app-preferences')).to.equal(null)

    // Its code is loaded when first asked for, so it appears a moment after the click
    const preferences = [...menu.shadowRoot.querySelectorAll('button.nav-menu-item')].find(
      item => item.textContent.trim() === 'Preferences'
    )
    preferences.click()
    await waitUntil(() => menu.shadowRoot.querySelector('app-preferences'))
    expect(customElements.get('app-preferences')).to.not.equal(undefined)
  })

  it("opens the media player's settings over the page, from the menu and from a link in the help", async () => {
    const menu = await setUp('<nav-menu></nav-menu>')
    const modal = () => menu.shadowRoot.querySelector('app-modal[heading="Media Player Settings"]')
    expect(menu.shadowRoot.querySelector('media-player-settings')).to.equal(null)
    ;[...menu.shadowRoot.querySelectorAll('button.nav-menu-item')]
      .find(item => item.textContent.trim() === 'Media Player')
      .click()
    await waitUntil(() => modal().open)
    expect(modal().querySelector('media-player-settings').folds).to.equal(true)
    modal().close()

    provideRoute({ name: 'songs' })
    await settle()
    const link = document.createElement('a')
    link.href = '/media'
    menu.shadowRoot.querySelector('app-modal[heading="Song Library"]').append(link)
    const click = new MouseEvent('click', { bubbles: true, composed: true, cancelable: true })
    link.dispatchEvent(click)
    expect(click.defaultPrevented).to.equal(true)
    await waitUntil(() => modal().open)
    provideRoute(null)
  })

  it('validates a pasted setlist link and opens it with its guest token', async () => {
    const menu = await setUp('<nav-menu></nav-menu>')
    const button = [...menu.shadowRoot.querySelectorAll('button.nav-menu-item')].find(
      item => item.textContent.trim() === 'Open setlist link'
    )
    const visits: string[] = []
    setRouter({
      navigate: async url => {
        visits.push(url)
        return true
      },
    })
    try {
      button.click()
      const modal = menu.shadowRoot.querySelector('app-modal[heading="Open setlist link"]')
      await waitUntil(() => modal.open)
      const form = modal.querySelector('form')
      const input = form.querySelector('input')
      input.value = '/join/a-code'
      form.requestSubmit()
      expect(input.validationMessage).to.equal('Paste a Chordless setlist link.')
      expect(visits).to.deep.equal([])

      input.value = '/setlist/set-1#sh_aaaaaaaaaaaaaaaaaaaaaa'
      input.dispatchEvent(new Event('input'))
      form.requestSubmit()
      expect(visits).to.deep.equal([`${location.origin}/setlist/set-1#sh_aaaaaaaaaaaaaaaaaaaaaa`])
      expect(modal.open).to.equal(false)
    } finally {
      setRouter(null)
    }
  })

  it("opens from an app-header's menu button, positioned under it", async () => {
    const menu = await setUp(`
      <app-header title="Test"></app-header>
      <nav-menu></nav-menu>
    `)
    const header = container.querySelector('app-header')
    await header.updateComplete
    const button = header.shadowRoot.querySelector('.nav-menu-button')

    button.click()
    await settle()
    expect(menu.isOpen()).to.equal(true)
    expect(menu.triggerButton).to.equal(button)

    button.click()
    await settle()
    expect(menu.isOpen()).to.equal(false)
  })

  it('is accessible when open', async () => {
    const menu = await setUp(`
      <button id="menu-button">Menu</button>
      <nav-menu for="menu-button"></nav-menu>
    `)
    container.querySelector('#menu-button').click()
    await settle()
    expect(menu.isOpen()).to.equal(true)
    await expect(menu).to.be.accessible(A11Y)
  })

  describe('the setlist section and the back item', () => {
    it('says which of its items was chosen, and closes', async () => {
      const menu = await setUp(
        `<nav-menu show-back-button back-label="Back to setlists" show-overview-link setlist-title="Sunday"></nav-menu>`
      )
      menu.songs = [{ title: 'First' }, { title: 'Second' }]
      await menu.updateComplete
      const seen: string[] = []
      menu.addEventListener(MenuBackClickEvent.type, () => seen.push('back'))
      menu.addEventListener(MenuOverviewClickEvent.type, () => seen.push('overview'))
      menu.addEventListener(MenuSongClickEvent.type, event => seen.push(`song ${event.index}`))
      expect(menu.shadowRoot.querySelector('.section-title').textContent).to.equal('Sunday')

      for (const selector of ['.back-button, [part~="back-button"]', '[part~="overview-item"]']) {
        menu.show()
        await settle()
        menu.shadowRoot.querySelector(selector).click()
        await settle()
        expect(menu.isOpen()).to.equal(false)
      }
      menu.show()
      await settle()
      menu.shadowRoot.querySelectorAll('.song-item')[1].click()
      await settle()
      expect(seen).to.deep.equal(['back', 'overview', 'song 1'])
      expect(menu.isOpen()).to.equal(false)
    })

    it('has none of that by default', async () => {
      const menu = await setUp('<nav-menu></nav-menu>')
      expect(menu.shadowRoot.querySelector('.setlist-section')).to.equal(null)
      expect(menu.shadowRoot.querySelector('[part~="back-button"]')).to.equal(null)
    })
  })

  describe('an update waiting', () => {
    const realApply = appUpdate.apply
    afterEach(() => {
      appUpdate.apply = realApply
      window.dispatchEvent(new AppUpdateChangeEvent(false))
    })

    it('offers to reload for it', async () => {
      const menu = await setUp('<nav-menu></nav-menu>')
      expect(menu.shadowRoot.querySelector('.update-item')).to.equal(null)
      let applied = 0
      appUpdate.apply = (async () => {
        applied++
      }) as typeof appUpdate.apply
      window.dispatchEvent(new AppUpdateChangeEvent(true))
      await menu.updateComplete
      menu.shadowRoot.querySelector('.update-item').click()
      expect(applied).to.equal(1)
    })
  })

  it('links to the setlists from email while any are waiting, saying how many', async () => {
    const menu = await setUp('<nav-menu></nav-menu>')
    const item = () => menu.shadowRoot.querySelector('[part~="waiting-item"]')
    expect(item()).to.equal(null)
    const waiting = (id: string) => ({ id, receivedAt: '', name: 'Sunday', date: '', songs: 3 })
    window.dispatchEvent(new WaitingImportsEvent([waiting('01ONE'), waiting('01TWO')]))
    await menu.updateComplete
    expect(item()?.getAttribute('href')).to.equal('/import-setlist')
    expect(item()?.textContent).to.contain('2 setlists from your email')
    window.dispatchEvent(new WaitingImportsEvent([]))
    await menu.updateComplete
    expect(item()).to.equal(null)
  })

  it('is positioned under the button it is shown from', async () => {
    const menu = await setUp(
      `<button id="b" style="position: fixed; top: 10px; left: 20px; height: 30px">B</button><nav-menu></nav-menu>`
    )
    menu.show(container.querySelector('#b'))
    await settle()
    expect(menu.dialog.style.top).to.equal('44px')
  })

  it('keeps the ways of adding songs', async () => {
    const menu = await setUp('<nav-menu></nav-menu>')
    expect(menu.shadowRoot.querySelector('a[href="/import-song"]')).to.not.equal(null)
  })
})
