import { html } from 'lit'
import '../../components/app-header.ts'
import '../../components/song-clash.ts'
import { t } from '../text.ts'
import { PageView } from './page-view.ts'

/** A song changed in two places: which version to use (/songs/<uuid>?clash), and the songs waiting for that (/songs?clash): docs/SONG_CLASH.md */
export class SongClashView extends PageView {
  override render() {
    const uuid = this.route?.name === 'song-clash' ? (this.route.songUuid ?? '') : ''
    return html`<app-header heading=${t('page-song-clash')}></app-header><main class="home-content"><song-clash .uuid=${uuid}></song-clash></main>`
  }
}
customElements.define('song-clash-view', SongClashView)

declare global {
  interface HTMLElementTagNameMap {
    'song-clash-view': SongClashView
  }
}
