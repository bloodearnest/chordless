import { expect, fixture, html } from '@open-wc/testing'
import {
  type AppHeader,
  EditModeToggleEvent,
  HeaderInfoClickEvent,
  HeaderMenuClickEvent,
  HeaderShareClickEvent,
  MelodyToggleEvent,
} from '../src/components/app-header.ts'
import { AppUpdateChangeEvent } from '../src/js/app-update.ts'
import { WaitingImportsEvent } from '../src/js/waiting-imports.ts'
import { nothingFor, waitUntil } from './test-helpers.ts'
import '../src/components/app-header.ts'

import { must } from './must.ts'

const { describe, it } = window

describe('app-header', () => {
  const shownTitle = header => header.shadowRoot.querySelector('.title .wide').textContent.trim()

  it('has a shorter heading for a phone, and a row under it, which change with the heading', async () => {
    const header = await fixture<AppHeader>(
      html`<app-header heading="Sun 18 Oct - Harvest"></app-header>`
    )
    const narrow = () => header.shadowRoot?.querySelector('.title .narrow')?.textContent?.trim()
    const sub = () => header.shadowRoot?.querySelector('.subtitle')?.textContent?.trim()
    // Without a phone heading the one heading serves
    expect(narrow()).to.equal('Sun 18 Oct - Harvest')
    expect(sub()).to.equal(undefined)
    header.phoneHeading = '18 Oct'
    header.subheading = 'Harvest'
    await waitUntil(() => narrow() === '18 Oct' && sub() === 'Harvest', 'the texts change')
    // (nothing but the row under changes)
    header.subheading = 'Sunday'
    await waitUntil(() => sub() === 'Sunday', 'the row under changes')
    expect(narrow()).to.equal('18 Oct')
  })

  it('shows a new heading after fading the old one out', async () => {
    const header = await fixture<AppHeader>(html`<app-header heading="First"></app-header>`)
    expect(shownTitle(header)).to.equal('First')
    header.heading = 'Second'
    await waitUntil(() => shownTitle(header) === 'Second', 'the heading changes')
  })

  it('ends on the latest heading when it changes again while fading', async () => {
    const header = await fixture<AppHeader>(html`<app-header heading="First"></app-header>`)
    header.heading = 'Second'
    await waitUntil(() => shownTitle(header) === 'Second', 'the second heading appears')
    header.heading = 'Third'
    await waitUntil(() => shownTitle(header) === 'Third', 'the latest heading is shown')
  })

  it('shows a heading set with setTitleInstant at once, in a single update', async () => {
    const header = await fixture<AppHeader>(html`<app-header heading="First"></app-header>`)
    let updates = 0
    const element = header as unknown as { performUpdate(): unknown }
    const update = element.performUpdate.bind(header)
    element.performUpdate = () => {
      updates++
      return update()
    }
    header.setTitleInstant('Second')
    await header.updateComplete
    await nothingFor(50)
    expect(shownTitle(header)).to.equal('Second')
    expect(updates).to.equal(1)
    // The next change fades as usual
    header.heading = 'Third'
    await waitUntil(() => shownTitle(header) === 'Third', 'the next change fades in')
  })

  describe('buttons', () => {
    const button = (header: AppHeader, selector: string) =>
      header.shadowRoot?.querySelector(selector) as HTMLButtonElement | null

    it('has only the menu button, and no second row of controls, by default', async () => {
      const header = await fixture<AppHeader>(html`<app-header heading="Plain"></app-header>`)
      expect(button(header, '.edit-toggle')).to.equal(null)
      expect(button(header, '.info-button')).to.equal(null)
      expect(header.shadowRoot?.querySelector<HTMLElement>('.header-row-2')?.hidden).to.equal(true)
      expect(header.shadowRoot?.querySelector('.logo')).to.equal(null)
      let menu: HeaderMenuClickEvent | null = null
      header.addEventListener(
        HeaderMenuClickEvent.type,
        event => (menu = event as HeaderMenuClickEvent)
      )
      button(header, '.nav-menu-button')?.click()
      expect(menu).to.not.equal(null)
      expect((menu as unknown as HeaderMenuClickEvent).trigger).to.equal(
        button(header, '.nav-menu-button')
      )
    })

    it('shows the logo when asked', async () => {
      const header = await fixture<AppHeader>(
        html`<app-header heading="Home" show-logo></app-header>`
      )
      expect(header.shadowRoot?.querySelector('.logo')).to.not.equal(null)
    })

    it('tells of the edit and info buttons being pressed', async () => {
      const header = await fixture<AppHeader>(
        html`<app-header heading="Page" show-edit-toggle show-info-button></app-header>`
      )
      const seen: string[] = []
      header.addEventListener(EditModeToggleEvent.type, () => seen.push('edit'))
      header.addEventListener(HeaderInfoClickEvent.type, () => seen.push('info'))
      button(header, '.edit-toggle')?.click()
      button(header, '.info-button')?.click()
      expect(seen).to.deep.equal(['edit', 'info'])
    })

    it('has a share button, or a printer in its place, only when asked: with a dot while shared, and left of the live icon', async () => {
      const header = await fixture<AppHeader>(
        html`<app-header heading="Page"><button slot="live">Live</button></app-header>`
      )
      expect(button(header, '.share-button')).to.equal(null)
      header.shareAction = 'share'
      await header.updateComplete
      const share = must(button(header, '.share-button'))
      expect(share.getAttribute('aria-label')).to.equal('Share or print')
      expect(share.querySelector('.shared-dot')).to.equal(null)
      expect(share.nextElementSibling?.getAttribute('name')).to.equal('live')
      let pressed = 0
      header.addEventListener(HeaderShareClickEvent.type, () => pressed++)
      share.click()
      expect(pressed).to.equal(1)
      header.shared = true
      await header.updateComplete
      expect(share.querySelector('.shared-dot')).to.not.equal(null)
      expect(share.getAttribute('aria-label')).to.equal('Share or print (shared now)')
      header.shared = false
      header.shareAction = 'print'
      await header.updateComplete
      expect(share.getAttribute('aria-label')).to.equal('Print setlist')
      expect(share.querySelector('app-icon')?.name).to.equal('printer')
    })

    it('draws the info button’s i without a circle of its own: the button is the circle', async () => {
      const header = await fixture<AppHeader>(
        html`<app-header heading="Page" show-info-button></app-header>`
      )
      const icon = must(button(header, '.info-button')?.querySelector('app-icon'))
      await icon.updateComplete
      expect(icon.shadowRoot?.querySelector('svg circle')).to.equal(null)
      expect(icon.shadowRoot?.querySelector('svg path')).to.not.equal(null)
    })

    it('has a melody button only when asked, which says what it will show and tells of being pressed', async () => {
      const plain = await fixture<AppHeader>(html`<app-header heading="Page"></app-header>`)
      expect(button(plain, '.melody-toggle')).to.equal(null)
      const header = await fixture<AppHeader>(
        html`<app-header heading="Page" show-melody-toggle></app-header>`
      )
      const toggle = must(button(header, '.melody-toggle'))
      expect(toggle.querySelector('app-icon')?.name).to.equal('treble-clef')
      expect(toggle.getAttribute('aria-label')).to.equal('Show the lead sheet')
      expect(toggle.getAttribute('aria-pressed')).to.equal('false')
      let pressed = 0
      header.addEventListener(MelodyToggleEvent.type, () => pressed++)
      toggle.click()
      expect(pressed).to.equal(1)
      header.melodyMode = true
      await header.updateComplete
      expect(toggle.getAttribute('aria-label')).to.equal('Show the lyrics')
      expect(toggle.getAttribute('aria-pressed')).to.equal('true')
      expect(toggle.classList.contains('active')).to.equal(true)
    })

    it('keeps a greyed-out melody button for a song with no lead sheet, which does nothing when pressed', async () => {
      const header = await fixture<AppHeader>(
        html`<app-header heading="Page" show-melody-toggle melody-unavailable></app-header>`
      )
      const toggle = must(button(header, '.melody-toggle')) as HTMLButtonElement
      expect(toggle.disabled).to.equal(true)
      expect(toggle.getAttribute('aria-label')).to.equal('No lead sheet for this song')
      let pressed = 0
      header.addEventListener(MelodyToggleEvent.type, () => pressed++)
      toggle.click()
      expect(pressed).to.equal(0)
    })

    it('marks the edit button while in edit mode', async () => {
      const header = await fixture<AppHeader>(
        html`<app-header heading="Page" show-edit-toggle edit-mode></app-header>`
      )
      const toggle = must(button(header, '.edit-toggle'))
      expect(toggle.classList.contains('active')).to.equal(true)
      // (dark on white: filled blue is the live icon's alone)
      expect(getComputedStyle(toggle).backgroundColor).to.equal('rgb(255, 255, 255)')
      expect(getComputedStyle(toggle).color).to.equal('rgb(44, 62, 80)')
    })

    it('shows the second row when something is in the controls slot', async () => {
      const header = await fixture<AppHeader>(
        html`<app-header heading="Page"><button slot="controls">Go</button></app-header>`
      )
      await header.updateComplete
      expect(header.shadowRoot?.querySelector<HTMLElement>('.header-row-2')?.hidden).to.equal(false)
    })

    it('shows a dot on the menu button while an update is waiting', async () => {
      const header = await fixture<AppHeader>(html`<app-header heading="Page"></app-header>`)
      expect(header.shadowRoot?.querySelector('.update-dot')).to.equal(null)
      window.dispatchEvent(new AppUpdateChangeEvent(true))
      await header.updateComplete
      expect(header.shadowRoot?.querySelector('.update-dot')).to.not.equal(null)
      expect(button(header, '.nav-menu-button')?.getAttribute('aria-label')).to.contain(
        'update ready'
      )
      header.remove()
      window.dispatchEvent(new AppUpdateChangeEvent(false))
    })

    it('shows the dot while a setlist from email is waiting', async () => {
      const header = await fixture<AppHeader>(html`<app-header heading="Page"></app-header>`)
      const waiting = { id: '01ONE', receivedAt: '', name: 'Sunday', date: '', songs: 3 }
      window.dispatchEvent(new WaitingImportsEvent([waiting]))
      await header.updateComplete
      expect(header.shadowRoot?.querySelector('.update-dot')).to.not.equal(null)
      expect(button(header, '.nav-menu-button')?.getAttribute('aria-label')).to.contain(
        'setlist from email'
      )
      window.dispatchEvent(new WaitingImportsEvent([]))
      await header.updateComplete
      expect(header.shadowRoot?.querySelector('.update-dot')).to.equal(null)
      header.remove()
    })
  })
})
