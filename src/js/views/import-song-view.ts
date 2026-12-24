import { html } from 'lit'
import { t } from '../text.ts'
import '../../components/app-header.ts'
import '../../components/add-lead-sheet.ts'
import '../../components/song-import.ts'
import { PageView } from './page-view.ts'

/**
 * Import songs from ChordPro files or pasted text, or from SongSelect via the bookmarklet (/import-song), or add a lead sheet to
 * one the library has (/import-song?song=<uuid>)
 */
export class ImportSongView extends PageView {
  override render() {
    if (this.route && 'songUuid' in this.route && this.route.songUuid) {
      return html`
        <app-header heading=${t('add-sheet-heading')}></app-header>
        <add-lead-sheet song-uuid=${this.route.songUuid}></add-lead-sheet>
      `
    }
    return html`
      <app-header heading=${t('menu-import')}></app-header>
      <song-import></song-import>
    `
  }
}
customElements.define('import-song-view', ImportSongView)

declare global {
  interface HTMLElementTagNameMap {
    'import-song-view': ImportSongView
  }
}
