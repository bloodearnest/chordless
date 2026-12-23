import { html } from 'lit'
import { t } from '../text.ts'
import '../../components/app-header.ts'
import '../../components/device-status.ts'
import { PageView } from './page-view.ts'

/** The This device page: whether Chordless can be relied on here, its version and updates, what it keeps, and repair */
export class DeviceView extends PageView {
  override render() {
    return html`
      <app-header heading=${t('menu-device')}></app-header>
      <main class="home-content">
        <device-status></device-status>
        <p style="margin: 1rem">
          <a href="/about">${t('footer-about')}</a> ·
          <a href="/contact">${t('footer-contact')}</a> ·
          <a href="/privacy.html" rel="external">${t('footer-privacy')}</a> ·
          <a href="/terms.html" rel="external">${t('footer-terms')}</a> ·
          <a href="/ios-debugging.html" rel="external">${t('footer-ios-debugging')}</a>
        </p>
      </main>
    `
  }
}
customElements.define('device-view', DeviceView)

declare global {
  interface HTMLElementTagNameMap {
    'device-view': DeviceView
  }
}
