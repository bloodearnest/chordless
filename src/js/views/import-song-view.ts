import { html } from 'lit'
import { t } from '../text.ts'
import '../../components/app-header.ts'
import '../../components/add-lead-sheet.ts'
import '../../components/import-queue.ts'
import '../../components/import-steps.ts'
import '../../components/saved-songs.ts'
import { PageView } from './page-view.ts'

/**
 * Importing songs (docs/IMPORT_WIZARD.md): those that wait, and the ways to add to them (/import-song), or the steps of one of them
 * (/import-song/<id>), and then whether to add what was saved to a setlist (/import-song?in=…&saved=…). And adding a lead sheet to a song the library has (/import-song?song=<uuid>)
 */
export class ImportSongView extends PageView {
  override render() {
    const { route } = this
    if (route && 'songUuid' in route && route.songUuid)
      return html`
        <app-header heading=${t('add-sheet-heading')}></app-header>
        <add-lead-sheet song-uuid=${route.songUuid}></add-lead-sheet>
      `
    if (route && 'songs' in route)
      return html`
        <app-header heading=${t('import-add-to-setlist')}></app-header>
        <saved-songs space-id=${route.spaceId} .saved=${route.songs}></saved-songs>
      `
    if (route?.name === 'import-song' && 'importId' in route)
      return html`
        <app-header heading=${t('check-heading')}></app-header>
        <import-steps
          import-id=${route.importId}
          email-id=${route.emailId ?? ''}
          space-id=${route.into ?? ''}
        ></import-steps>
      `
    return html`
      <app-header heading=${t('menu-import')}></app-header>
      <import-queue></import-queue>
    `
  }
}
customElements.define('import-song-view', ImportSongView)

declare global {
  interface HTMLElementTagNameMap {
    'import-song-view': ImportSongView
  }
}
