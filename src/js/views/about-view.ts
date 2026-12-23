import { html } from 'lit'
import { t } from '../text.ts'
import '../../components/about-chordless.ts'
import '../../components/app-header.ts'
import { PageView } from './page-view.ts'

/** The About page: what Chordless is, for someone new to it (how it is on this device: device-view.ts) */
export class AboutView extends PageView {
  override render() {
    return html`
      <app-header heading=${t('menu-about')}></app-header>
      <main class="home-content">
        <about-chordless></about-chordless>
        <p style="margin: 1rem">
          <a href="/contact">${t('footer-contact')}</a> ·
          <a href="/privacy.html" rel="external">${t('footer-privacy')}</a> ·
          <a href="/terms.html" rel="external">${t('footer-terms')}</a> ·
          <a href="/licences.html" rel="external">${t('footer-licences')}</a>
        </p>
      </main>
    `
  }
}
customElements.define('about-view', AboutView)

declare global {
  interface HTMLElementTagNameMap {
    'about-view': AboutView
  }
}
