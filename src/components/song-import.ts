import { ContextConsumer } from '@lit/context'
import { html, LitElement } from 'lit'
import { createRef, type Ref, ref } from 'lit/directives/ref.js'
import { rangeOfChart, withRange } from '../js/chart-range.ts'
import type { Person, Setlist, SongRecord, Space } from '../js/data-types.ts'
import type { ChordlessDB } from '../js/db.ts'
import {
  createSetlist,
  determineSetlistType,
  getNextSunday,
  normalizeTitle,
  openSpace,
} from '../js/db.ts'
import { type ChartInfo, parseChartText, songOfChart } from '../js/email-setlist.ts'
import { type LibrarySong, matchLibrary } from '../js/import-plan.ts'
import { libraryForMatching } from '../js/import-setlist.ts'
import { IncomingSongsEvent, takeIncoming } from '../js/incoming-songs.ts'
import {
  compareCharts,
  keyOfChart,
  licenceOfChart,
  originOfChart,
  sourceToImprove,
} from '../js/library-repair.ts'
import { type SongDetails, songDetailsToChordpro } from '../js/lyrics-chordpro.ts'
import { ChordProParser } from '../js/parser.ts'
import { getSignedInUser, getSpacePeople, identifyMe, settleLeader } from '../js/people.ts'
import { rich } from '../js/rich-text.ts'
import {
  createSong,
  findExistingSong,
  importAsOriginal,
  importAsVariant,
  replaceSong,
  setSongRange,
  unsavedSong,
} from '../js/song-utils.ts'
import { songSelectLink } from '../js/songselect-link.ts'
import {
  keepOnServer,
  NoStagingError,
  type StagedPdf,
  type StagedPdfs,
  stagePdf,
} from '../js/stage-pdf.ts'
import { t } from '../js/text.ts'
import { toast } from '../js/toast.ts'
import { formatSetlistDate, toLocalDateString } from '../js/utils/date-utils.ts'
import { errorMessage, failedWith } from '../js/utils/errors.ts'
import { workerConnection } from '../js/worker-connection.ts'
import type { AppModal } from './app-modal.ts'
import { rangePickers } from './range-pickers.ts'
import './app-modal.ts'
import './chart-diff.ts'
import './songselect-help.ts'
import {
  type DuplicateActions,
  type DuplicateChoice,
  type ImportItem,
  isUnresolved,
  renderDuplicates,
  statusOf,
  suggested,
  updatesWithoutAsking,
} from './import-duplicates.ts'
import { isUndecided, renderSheetChoice } from './import-sheet-choice.ts'
import type {
  SetlistDetailsIdentifyEvent,
  SetlistDetailsSaveEvent,
} from './setlist-details-form.ts'
import './setlist-details-form.ts'
import { importTargetOf } from '../js/default-space.ts'
import { displayPreferencesContext } from '../js/display-preferences.ts'
import {
  chartWithLeadSheet,
  type KeptMelody,
  keepMelody,
  type LeadSheetRead,
  type MelodyRead,
} from '../js/lead-sheet.ts'
import {
  analyseLeadSheet,
  type SettledSheet,
  type SheetAnalysis,
  type SheetPick,
  settleLeadSheet,
} from '../js/lead-sheet-import.ts'
import { goTo } from '../js/navigation.ts'
import { describeSignature, noteName } from '../js/pitch.ts'
import type { Score } from '../js/score.ts'
import { SONGSELECT } from '../js/song-source.ts'
import { ensureDefaultSpace, getSpaceById, isOneOfMine, listSpaces } from '../js/space.ts'
import { noteLicence } from '../js/space-licence.ts'
import type { NoteNames } from '../js/transpose.ts'
import { WaitingImportsEvent, waitingImports } from '../js/waiting-imports.ts'
import { renderImportTarget } from './import-target.ts'
import { songImportStyles } from './song-import-styles.ts'

/** The import is done, and the page is about to go to url. Cancelable: preventDefault() stops the navigation (for tests) */
export class SongImportedEvent extends Event {
  static readonly type = 'song-import:imported'
  readonly url: string
  constructor(url: string) {
    super(SongImportedEvent.type, { bubbles: true, composed: true, cancelable: true })
    this.url = url
  }
}

const SONGSELECT_ORIGIN = 'https://songselect.ccli.com'

const parser = new ChordProParser()

const NOT_TEXT = /^(image|audio|video|font)\/|^application\/(pdf|zip)/

/** A shared PDF chart whose song the library lacks, or is not sure of */
interface UnmatchedChart {
  title: string
  key: string | null
  /** SongSelect's page for the song, to import it with the bookmarklet */
  link: string
  /** Songs it might be: the person says */
  candidates: LibrarySong[]
}

/** A SongSelect chart (from a file) that has no lead sheet with it */
const lacksLeadSheet = (song: IncomingSong) =>
  Boolean(song.chordproText) &&
  !song.leadSheet &&
  originOfChart(song.source, song.chordproText as string) === SONGSELECT

const isPdf = (file: File) => file.type === 'application/pdf' || /\.pdf$/i.test(file.name)

/** A song arriving to be imported (from a file, pasted text or the bookmarklet) */
export interface IncomingSong {
  name?: string
  chordproText?: string
  /** SongSelect's details for a song it has no ChordPro for: its lyrics are made into a minimal chart (lyrics-chordpro.ts) */
  songDetails?: SongDetails
  metadata?: { title?: string; ccliNumber?: string | null }
  source?: string
  /** Why it cannot be imported, if it cannot */
  skip?: string
  /** The song's SongSelect lead sheet (a PDF), in the chart's key: read for the melody's range, and not kept */
  leadSheet?: ArrayBuffer
  /** The lead sheet once it is staged and read by the Worker (a PDF chosen with its ChordPro is staged to be paired with it) */
  staged?: StagedPdf
}

/** What came of a song's lead sheet when it was read: put on its row, or waiting for a choice, with whether the melody was saved */
interface KeptSheet {
  sheet?: SettledSheet
  saved?: boolean
  decision?: ImportItem['decision']
}

/** The most the Worker takes of a PDF (`worker/src/library-pdf.ts`) */
const MAX_STAGED_PDF = 1024 * 1024

/** Up to this many songs imported at once are listed; more are folded behind a count of what came of them */
const MANY_SONGS = 8

/** "Amazing Grace.cho" -> "Amazing Grace" */
function titleFromFileName(name: string): string {
  return name.replace(/\.[^.]+$/, '')
}

/**
 * SongImport Component
 *
 * Imports songs from ChordPro files the user picks, ChordPro text they paste,
 * or the SongSelect bookmarklet (this is the page it opens: it tells the
 * bookmarklet it's ready and receives the song). Each song is saved to the
 * library, unless a copy is already there, when the user chooses whether to
 * update it. Then it offers: add the songs to a setlist, add them to a new
 * setlist, or just keep them in the library. Each choice ends by going to the
 * setlist or library.
 *
 * Usage:
 *   <song-import></song-import>
 *
 * Events:
 * @fires SongImportedEvent - url, where the page is about to go. Cancelable:
 *   preventDefault() stops the navigation (for tests).
 */
export class SongImport extends LitElement {
  static override properties = {
    _state: { state: true }, // 'pick' | 'choices'
    _error: { state: true },
    _progress: { state: true }, // what an import is doing
    _busy: { state: true }, // files with a PDF are being read
    _noSheets: { state: true }, // SongSelect charts chosen with no lead sheet, held while the person is asked
    _applying: { state: true }, // 'Importing 3 of 140…' while the choices are carried out
    _manual: { state: true }, // chose to import another way, with the bookmarklet's tab open
    // [{song, chordproText, isDuplicate, choice: null | 'update' | 'use-existing'}]
    _imports: { state: true },
    _skipped: { state: true }, // ['name: reason'], files that weren't songs
    _unmatched: { state: true }, // shared PDFs the library has no song for
    _setlists: { state: true },
    _people: { state: true },
    _meId: { state: true },
    _askWho: { state: true },
    _spaces: { state: true }, // the spaces an import can go to
    _spaceId: { state: true }, // the one it goes to
    _online: { state: true }, // importing talks to SongSelect and Chordless: not offline
    _waiting: { state: true }, // how many setlists from email wait to be made
    _newSetlist: { state: true },
    _low: { state: true }, // the notes the range pickers are on
    _high: { state: true },
  }

  declare _state: 'pick' | 'choices'
  declare _noSheets: IncomingSong[] | undefined
  declare _error: string
  declare _progress: string
  declare _low: number
  declare _high: number
  declare _busy: boolean
  declare _applying: string
  declare _manual: boolean
  declare _imports: ImportItem[]
  declare _skipped: string[]
  declare _unmatched: UnmatchedChart[]
  declare _setlists: Setlist[]
  declare _people: Person[]
  declare _meId: string | null
  declare _askWho: boolean
  declare _spaces: Space[]
  declare _spaceId: string
  declare _online: boolean
  declare _waiting: number
  /** Whether the person chose where the songs go (the default does not override that) */
  _spaceChosen = false
  /** Once the spaces are known */
  _spacesLoaded: Promise<void> = Promise.resolve()
  /** The batch being imported has already told its space the licence number its charts carry */
  _licenceNoted = false
  /** What was last read, to read again if the space it goes to is changed */
  _incoming: IncomingSong[] = []
  /** The songs this import made new in the space (taken back if it is changed) */
  _created: SongRecord[] = []
  /** Which of a song's two versions goes in a setlist, where both were kept */
  _version: 'chordpro' | 'sheet' = 'chordpro'
  _afterVersion: (() => void) | null = null
  _versionModalRef: Ref<AppModal> = createRef()
  /** The staged PDFs not yet made their songs' PDFs, by the uuid of the song */
  _staged: StagedPdfs = new Map()
  /** Makes what was imported reach the server (a test swaps it) */
  keep = keepOnServer
  /** Whether a choice about a duplicate has been carried out: the space can no longer be changed */
  _applied = false
  declare _newSetlist: Partial<Setlist> | null

  _paste: Ref<HTMLTextAreaElement>
  _setlistSelect: Ref<HTMLSelectElement>
  _newSetlistModalRef: Ref<AppModal>
  _db: ChordlessDB | null = null

  static override styles = songImportStyles

  /** Stages a PDF with the Worker, which reads it: the browser does not (a test gives its own) */
  stage: typeof stagePdf = stagePdf

  /** How notes are named (docs/TRANSPOSING.md), as the page's display preferences have it, kept current */
  #display = new ContextConsumer(this, { context: displayPreferencesContext, subscribe: true })
  get #names(): NoteNames {
    return this.#display.value?.noteNames ?? 'scale'
  }

  constructor() {
    super()
    this._paste = createRef()
    this._setlistSelect = createRef()
    this._newSetlistModalRef = createRef()
    this._state = 'pick'
    this._error = ''
    this._progress = t('import-waiting')
    this._busy = false
    // (a song with no range starts at a comfortable octave: D4 to D5)
    this._low = 62
    this._high = 74
    this._applying = ''
    this._manual = false
    this._imports = []
    this._skipped = []
    this._unmatched = []
    this._setlists = []
    this._people = []
    this._meId = null
    this._askWho = false
    this._spaces = []
    this._spaceId = ''
    this._online = navigator.onLine
    this._waiting = waitingImports.waiting.length
    this._newSetlist = null
    this._onMessage = this._onMessage.bind(this)
  }

  override connectedCallback() {
    super.connectedCallback()
    window.addEventListener('message', this._onMessage)
    window.addEventListener(IncomingSongsEvent.type, this._onIncoming)
    window.addEventListener(WaitingImportsEvent.type, this._onWaiting)
    window.addEventListener('online', this._onNetwork)
    window.addEventListener('offline', this._onNetwork)
    this._online = navigator.onLine
    this._waiting = waitingImports.waiting.length
    this._signalReady()
    this._spacesLoaded = this._loadSpaces()
    // Files the system opened with Chordless, or something another app shared to it
    void this._takeIncoming()
  }

  override disconnectedCallback() {
    super.disconnectedCallback()
    window.removeEventListener('message', this._onMessage)
    window.removeEventListener(IncomingSongsEvent.type, this._onIncoming)
    window.removeEventListener(WaitingImportsEvent.type, this._onWaiting)
    window.removeEventListener('online', this._onNetwork)
    window.removeEventListener('offline', this._onNetwork)
  }

  _onNetwork = (): void => {
    this._online = navigator.onLine
  }

  _onWaiting = (event: WaitingImportsEvent): void => {
    this._waiting = event.waiting.length
  }

  _onIncoming = (): void => {
    void this._takeIncoming()
  }

  /** The spaces to import into; it goes to the default space (docs/SPACES.md, "Presenting spaces") unless told otherwise */
  async _loadSpaces(): Promise<void> {
    this._spaces = (await listSpaces()).filter(isOneOfMine)
    if (this._spaceId) return
    const target = importTargetOf(this._spaces)
    const spaceId = target?.id ?? (await ensureDefaultSpace()).id
    // A choice made while the fallback space was loading wins over initialization.
    if (!this._spaceId) this._spaceId = spaceId
  }

  /**
   * Songs that arrive from outside the app, from the bookmarklet or shared to it, have no tab in
   * front of the person, so they go to the default space (docs/SPACES.md, "Presenting spaces"),
   * unless the person already chose another or it is the only one that can be written to
   */
  async _useDefaultSpace(): Promise<void> {
    await this._spacesLoaded
    if (this._spaceChosen || this._state === 'choices') return
    const target = importTargetOf((await listSpaces()).filter(isOneOfMine))
    if (target && this._spaces.some(space => space.id === target.id)) this._spaceId = target.id
  }

  /** The database of the space being imported into */
  async _targetDB(): Promise<ChordlessDB> {
    if (!this._spaceId) this._spaceId = (await ensureDefaultSpace()).id
    return openSpace(this._spaceId)
  }

  /**
   * Import into another space. Songs already read are taken back from the space they were put in
   * and read again in the new one, so long as nothing has been decided about them.
   */
  async _chooseSpace(spaceId: string): Promise<void> {
    this._spaceChosen = true
    if (spaceId === this._spaceId) return
    const incoming = this._incoming
    if (this._state === 'choices') {
      for (const song of this._created) {
        await this._database().deleteSong(song.uuid)
      }
    }
    this._created = []
    this._spaceId = spaceId
    if (this._state === 'choices') await this.receiveAll(incoming)
  }

  async _takeIncoming(): Promise<void> {
    const incoming = await takeIncoming()
    if (!incoming) return
    await this._useDefaultSpace()
    const pdfs = incoming.files.filter(isPdf)
    this._startReading(pdfs)
    try {
      const songs = await this._songsFromFiles(incoming.files.filter(file => !isPdf(file)))
      if (incoming.text.trim()) {
        songs.push({ name: t('import-name-shared'), chordproText: incoming.text, source: 'share' })
      }
      // (a PDF of a song that came with it is its lead sheet; the others are charts to match)
      const charts = await this._pairLeadSheets(songs, pdfs)
      if (songs.length) await this.receiveAll(songs)
      if (charts.length) await this._matchCharts(charts)
    } finally {
      this._busy = false
    }
  }

  /** Say so while PDFs are read: it takes a moment */
  _startReading(pdfs: File[]): void {
    this._busy = pdfs.length > 0
    this._progress = t('import-reading-pdf')
  }

  /**
   * Pair each PDF with the ChordPro it is the lead sheet of, among those chosen with it: the song
   * with its CCLI number (printed at the foot of the sheet), or else with its title. The sheet is
   * then read for the song's melody range, as a bookmarklet's is. Returns the PDFs that go with
   * none of them.
   */
  async _pairLeadSheets(songs: IncomingSong[], pdfs: File[]): Promise<File[]> {
    if (!pdfs.length || !songs.some(song => song.chordproText)) return pdfs
    const unpaired: File[] = []
    for (const pdf of pdfs) {
      const bytes = await pdf.arrayBuffer()
      const staged = await this._stagePdf(bytes, pdf.name)
      const chart = staged.chart
      const titles = [chart.title, chart.textTitle]
        .filter(Boolean)
        .map(title => normalizeTitle(title as string))
      const about = (song: IncomingSong) => {
        // (it is only asked of songs that have a chart)
        const meta = parser.parse(song.chordproText as string).metadata
        return { ccli: meta.ccliSongNumber || meta.ccli, title: meta.title ?? '' }
      }
      const open = songs.filter(song => song.chordproText && !song.leadSheet)
      const match =
        open.find(song => chart.ccli && about(song).ccli === chart.ccli) ??
        open.find(song => titles.includes(normalizeTitle(about(song).title)))
      if (match) {
        match.leadSheet = bytes
        match.staged = staged
      } else unpaired.push(pdf)
    }
    return unpaired
  }

  /**
   * Find the library's songs for PDF charts (a leader's, shared from a chat): read as an
   * emailed chart is, and matched the same way. The PDF is never imported (see import-plan.ts):
   * the library has the SongSelect chart or nothing, and a song it lacks is linked to SongSelect.
   */
  async _matchCharts(pdfs: File[]): Promise<void> {
    try {
      const db = await this._targetDB()
      this._db = db
      const library = await libraryForMatching(db)
      const found: { uuid: string; key: string | null }[] = []
      const unmatched: UnmatchedChart[] = []
      for (const pdf of pdfs) {
        const chart = await this._chartOfPdf(await pdf.arrayBuffer(), pdf.name)
        const song = songOfChart(chart)
        const match = matchLibrary(song, library)
        if (match.kind === 'ccli' || match.kind === 'title')
          found.push({ uuid: match.song.uuid, key: song.key })
        else {
          const candidates = match.kind === 'possible' ? match.candidates : []
          unmatched.push({
            title: song.title,
            key: song.key,
            link: songSelectLink(song),
            candidates,
          })
        }
      }
      this._unmatched = [...this._unmatched, ...unmatched]
      await this._addLibrarySongs(found)
    } catch (error) {
      console.error('[Import] Failed to read a chart:', error)
      this._showError(
        failedWith(
          error,
          t('import-chart-failed', { reason: errorMessage(error) }),
          t('import-chart-failed-plain')
        )
      )
    }
  }

  /** Offer songs already in the library, as if just imported: to sing, or to add to a setlist */
  async _addLibrarySongs(songs: { uuid: string; key: string | null }[]): Promise<void> {
    const db = this._database()
    const records = await db.getAllSongs()
    const added: ImportItem[] = []
    for (const { uuid, key } of songs) {
      const song = records.find(record => record.uuid === uuid)
      if (!song || [...this._imports, ...added].some(item => item.song.uuid === uuid)) continue
      added.push({ song, chordproText: '', isDuplicate: false, choice: null, key })
    }
    if (!this._imports.length && !added.length) return
    this._imports = [...this._imports, ...added]
    this._setlists = (await db.getAllSetlists()).sort((a, b) => b.date.localeCompare(a.date))
    this._state = 'choices'
  }

  async _useCandidate(chart: UnmatchedChart, candidate: LibrarySong): Promise<void> {
    this._unmatched = this._unmatched.filter(each => each !== chart)
    await this._addLibrarySongs([{ uuid: candidate.uuid, key: chart.key }])
  }

  _renderUnmatched() {
    return this._unmatched.map(
      chart => html`
        <div class="status unmatched">
          <p>${rich('import-unmatched', { title: chart.title }, { strong: words => html`<strong>${words}</strong>` })}</p>
          ${chart.candidates.map(
            candidate =>
              html`<button class="btn" @click=${() => this._useCandidate(chart, candidate)}>${t('import-use', { title: candidate.title })}</button>`
          )}
          <p><a href=${chart.link} target="_blank" rel="noopener">${t('import-find')}</a></p>
        </div>
      `
    )
  }

  _onMessage(event: MessageEvent): void {
    if (event.origin !== SONGSELECT_ORIGIN) return
    if (event.data?.type === 'CHORDLESS_IMPORT') {
      this._progress = t('import-reading-song')
      void this._useDefaultSpace().then(() => this.receive(event.data.data))
    } else if (event.data?.type === 'CHORDLESS_IMPORT_FAILED') {
      // (what the bookmarklet says went wrong is for whoever wrote it: kept for the console)
      console.warn('[Import] SongSelect failed:', event.data.data?.message)
      this._showError(t('import-songselect-failed-plain'))
    }
  }

  /** Tell the bookmarklet's page (our opener) that we can take the song */
  _signalReady(): void {
    if (!window.opener) return
    try {
      window.opener.postMessage({ type: 'CHORDLESS_READY' }, SONGSELECT_ORIGIN)
    } catch {
      // The opener has gone, or isn't the page we were told of: it has nothing to be told
    }
  }

  /**
   * Import a song from the bookmarklet: {chordproText, metadata: {title,
   * ccliNumber}, source}
   */
  receive(song: IncomingSong): Promise<void> {
    return this.receiveAll([song])
  }

  /**
   * Import songs from ChordPro files. With `askForSheets` (files the person chose), SongSelect charts that
   * came with no lead sheet are held, and the person asked whether they have it (`_noSheets`)
   */
  async importFiles(files: File[], askForSheets = false): Promise<void> {
    const pdfs = files.filter(isPdf)
    this._startReading(pdfs)
    try {
      const songs = await this._songsFromFiles(files.filter(file => !isPdf(file)))
      await this._skipUnpaired(songs, pdfs)
      if (askForSheets && songs.some(lacksLeadSheet)) {
        this._noSheets = songs
        return
      }
      await this.receiveAll(songs)
    } finally {
      this._busy = false
    }
  }

  /** A PDF is a song's lead sheet if the song is chosen with it: a PDF of none is not imported */
  async _skipUnpaired(songs: IncomingSong[], pdfs: File[]): Promise<void> {
    for (const pdf of await this._pairLeadSheets(songs, pdfs)) {
      songs.push({ name: pdf.name, skip: 'a PDF, but no ChordPro chosen with it is of this song' })
    }
  }

  /** The person chose the lead sheets of the songs they were asked about: pair them, then import */
  async _addLeadSheets(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement
    const pdfs = [...(input.files as FileList)].filter(isPdf)
    input.value = ''
    const songs = this._noSheets
    if (!songs || !pdfs.length) return
    this._noSheets = undefined
    this._startReading(pdfs)
    try {
      await this._skipUnpaired(songs, pdfs)
      await this.receiveAll(songs)
    } finally {
      this._busy = false
    }
  }

  /** The person has no lead sheets to add: import the charts as they are */
  async _importWithoutSheets(): Promise<void> {
    const songs = this._noSheets
    this._noSheets = undefined
    if (songs) await this.receiveAll(songs)
  }

  _renderAskForSheets() {
    const titles = (this._noSheets ?? []).filter(lacksLeadSheet).map(song => song.name)
    return html`
      <section class="ask-sheets" role="group" aria-labelledby="ask-sheets-heading">
        <h2 id="ask-sheets-heading">${t('import-ask-sheets-heading', { count: titles.length })}</h2>
        <p>${t('import-ask-sheets-why')}</p>
        <ul class="why">
          <li>${t('import-ask-sheets-why-melody')}</li>
          <li>${t('import-ask-sheets-why-structure')}</li>
          <li>${t('import-ask-sheets-why-accurate')}</li>
        </ul>
        <p>${t('import-ask-sheets-how')}</p>
        <p>${t('import-ask-sheets-list')}</p>
        <ul class="titles">${titles.map(title => html`<li>${title}</li>`)}</ul>
        <div class="ask-actions">
          <label class="btn primary choose-sheets">
            ${t('import-ask-sheets-choose')}
            <input type="file" accept="application/pdf,.pdf" multiple hidden @change=${this._addLeadSheets} />
          </label>
          <button class="btn import-without" @click=${this._importWithoutSheets}>${t('import-ask-sheets-without')}</button>
        </div>
      </section>
    `
  }

  /** The songs in ChordPro files (one that is not text is listed as skipped) */
  async _songsFromFiles(files: File[]): Promise<IncomingSong[]> {
    const songs: IncomingSong[] = []
    for (const file of files) {
      // (a JSON file is data, such as the backfill's manifest in the folder it saves to, and never a chart)
      if (/\.json$/i.test(file.name) || file.type === 'application/json') {
        songs.push({ name: file.name, skip: 'a JSON file, not a ChordPro chart' })
        continue
      }
      // ChordPro has no registered type, so .cho files come as '' or
      // application/octet-stream: rule out what's plainly not text instead
      const chordproText = NOT_TEXT.test(file.type) ? '' : await file.text()
      if (!chordproText || chordproText.includes('\0')) {
        songs.push({ name: file.name, skip: 'not a text file' })
        continue
      }
      songs.push({
        name: file.name,
        chordproText,
        metadata: { title: titleFromFileName(file.name) },
        source: 'file',
      })
    }
    return songs
  }

  async _onFilesChosen(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement
    const files = [...(input.files as FileList)]
    input.value = '' // so choosing the same files again still imports
    if (files.length) await this.importFiles(files, true)
  }

  _importPasted(): void {
    const chordproText = this._paste.value?.value ?? ''
    this.receiveAll([{ name: t('import-name-pasted'), chordproText, source: 'paste' }])
  }

  /**
   * A chart from SongSelect carries the church's CCLI licence number. A space that has none yet
   * takes the first one it sees, for its records (docs/CCLI.md); one it
   * has already is left, whatever a later chart says.
   */
  async _noteLicence(chordproText: string): Promise<void> {
    // (once for a batch: the Worker is asked, for a Team)
    if (this._licenceNoted) return
    const licence = licenceOfChart(chordproText)
    if (!licence) return
    this._licenceNoted = true
    const space = await getSpaceById(this._spaceId)
    if (space) await noteLicence(space, licence)
  }

  /**
   * Import songs: [{chordproText, metadata: {title, ccliNumber}, source, name}].
   * Saves each to the library, unless a copy is already there, and shows the
   * choices. A song with `skip` (a reason) is listed as not imported.
   */
  async receiveAll(songs: IncomingSong[]): Promise<void> {
    this._error = ''
    this._licenceNoted = false
    this._incoming = songs
    this._created = []
    try {
      const db = await this._targetDB()
      this._db = db
      const imports: ImportItem[] = []
      const skipped: string[] = []
      const importUser = (await getSignedInUser())?.name
      for (const {
        chordproText: chartText = '',
        songDetails,
        metadata = {},
        source,
        name,
        skip,
        leadSheet,
        staged: paired,
      } of songs) {
        const incomingText = chartText || (songDetails && songDetailsToChordpro(songDetails)) || ''
        if (skip || !incomingText.trim()) {
          skipped.push(`${name}: ${skip || 'empty'}`)
          continue
        }
        const { chordproText, outcome, melody, notes, sheet, staged } = await this._chartWithRange(
          incomingText,
          leadSheet,
          paired
        )
        // As createSong does: the chart's own title and CCLI number win
        const parsed = parser.parse(chordproText).metadata
        const ccliNumber = parsed.ccliSongNumber || parsed.ccli || metadata.ccliNumber || null
        const title = parsed.title || metadata.title || 'Untitled'

        // (a download from SongSelect is SongSelect's, though it came as a file or as text)
        const origin = originOfChart(source, chordproText)
        const existing = await findExistingSong(ccliNumber, title, db)
        const options = { ccliNumber, title, importSource: origin, importUser }
        const existingText = existing
          ? ((await db.getChordPro(existing.chordproFileId))?.content ?? '')
          : ''
        const comparison = existing ? compareCharts(existingText, chordproText) : undefined
        // A song that is new, or the library's with the same ChordPro chart, is put together with its lead sheet now, unless the lead sheet does
        // not match the chart: then the person is asked what to keep, and nothing of the song is saved or sent until they have said
        const together = !existing || comparison?.verdict === 'identical'
        const about = existing ?? unsavedSong(chordproText, options)
        const analysis =
          together && sheet ? await analyseLeadSheet(db, about, chordproText, sheet) : undefined
        const waits = Boolean(analysis?.differs && !analysis.unchanged)
        let song = about
        let kept: KeptSheet = {}
        if (waits && analysis) kept = { decision: { analysis, pick: 'both' } }
        else {
          if (origin === SONGSELECT) await this._noteLicence(chordproText)
          if (!existing) {
            song = await createSong(chordproText, options, db)
            this._created.push(song)
          }
          if (together) {
            this._keepStaged(song, staged)
            kept = await this._settleSheet(song, analysis, sheet, notes)
          }
        }
        const item: ImportItem = {
          song,
          chordproText,
          isDuplicate: Boolean(existing),
          choice: null,
          leadSheet: outcome,
          melody,
          notes,
          sheetScore: sheet,
          stageId: staged?.stageId,
          sheet: kept.sheet,
          decision: kept.decision,
          ...(waits && !existing ? { create: { options, origin } } : {}),
          melodySaved: kept.saved,
          source: origin,
          importUser,
        }
        if (existing) {
          item.existingText = existingText
          item.comparison = comparison
          if (comparison?.verdict === 'identical') {
            // (the same chart again: nothing to ask of it)
            item.choice = 'use-existing'
            // and if it is now known to be SongSelect's, the library's record of where it is from
            // (which said a file, or nothing) catches up, once the lead sheet is settled
            if (!waits && (await this._catchUpSource(existing, origin))) item.sourceSet = true
          } else item.pick = suggested(item)
        }
        imports.push(item)
      }
      this._skipped = skipped
      if (!imports.length) {
        this._showError(t('import-none', { skipped: skipped.join(', ') }))
        return
      }
      this._imports = imports

      const setlists = await db.getAllSetlists()
      this._setlists = setlists.sort((a, b) => b.date.localeCompare(a.date))
      this._state = 'choices'

      // The same song as the library's is updated, with no question: there is nothing to decide
      const same = imports.filter(item => updatesWithoutAsking(item))
      for (const item of same) {
        item.pick = 'update'
        item.auto = true
      }
      await this._applyPicks(same)
    } catch (error) {
      console.error('[Import] Failed to process song:', error)
      this._showError(
        failedWith(
          error,
          t('import-process-failed', { reason: errorMessage(error) }),
          t('import-process-failed-plain')
        )
      )
    }
  }

  /**
   * The chart with its melody's range in it, from the song's lead sheet, and the melody to keep (lead-sheet.ts). The lead sheet is read
   * by the Worker, which keeps the PDF: staged here, unless it was staged already to be paired with its chart. One that could not be
   * staged is one that could not be read.
   */
  async _chartWithRange(
    chordproText: string,
    leadSheet: unknown,
    staged?: StagedPdf
  ): Promise<LeadSheetRead & { staged?: StagedPdf }> {
    let failure: unknown
    // (a lead sheet is about 125 KB: one over what the Worker takes is not one, and is not sent)
    if (!staged && leadSheet instanceof ArrayBuffer && leadSheet.byteLength <= MAX_STAGED_PDF) {
      this._progress = t('import-reading-leadsheet')
      try {
        staged = await this._stagePdf(leadSheet, '')
      } catch (error) {
        failure = error
      }
    }
    const read = await chartWithLeadSheet(chordproText, leadSheet, async () => {
      if (failure) throw failure
      return staged?.score ?? null
    })
    return { ...read, staged }
  }

  /**
   * What a PDF chart says of itself, to find its song in the library: read by the Worker where the space is on the server, and else from
   * its filename (the chart is never imported, so nothing needs the server)
   */
  async _chartOfPdf(pdf: ArrayBuffer, name: string): Promise<ChartInfo> {
    try {
      return (await this._stagePdf(pdf, name)).chart
    } catch (error) {
      if (error instanceof NoStagingError) return parseChartText('', name)
      throw error
    }
  }

  /** Stage a PDF in the space the import goes to, which keeps it and reads it */
  async _stagePdf(pdf: ArrayBuffer, name: string): Promise<StagedPdf> {
    return this.stage(await getSpaceById(this._spaceId), pdf, name, workerConnection())
  }

  /** Remember a song's staged PDF, to make it the song's PDF once the song is on the server */
  _keepStaged(song: SongRecord, staged: StagedPdf | undefined): void {
    if (staged) this._staged.set(song.uuid, staged.stageId)
  }

  /**
   * Make what was imported reach the server (`stage-pdf.ts`): the songs are synced, and the staged PDFs made their songs' PDFs. The import
   * is written on this device first, so a failure says so, with a way to try again: nothing is lost, and what is waiting is still here.
   */
  async _keepOnServer(): Promise<void> {
    // (every song waits on a choice: nothing was saved, so there is nothing to send)
    if (this._imports.length && this._imports.every(item => isUndecided(item))) return
    try {
      await this.keep(
        await getSpaceById(this._spaceId),
        this._staged,
        /* v8 ignore next 3 -- wiring to the real sync: the order (sync, then each move) is tested in stage-pdf.node.test.ts */
        async spaceId => (await import('../js/space-data-runtime.ts')).syncSpaceDataFor(spaceId),
        workerConnection()
      )
    } catch (error) {
      console.error('[Import] Could not save the import to the server:', error)
      toast(t('import-not-on-server'), {
        kind: 'error',
        details: errorMessage(error),
        action: { label: t('action-try-again'), run: () => this._keepOnServer() },
      })
    }
  }

  /** Keep the melody with the song (replacing the one it had), to be synced beside the chart */
  _keepMelody(song: SongRecord, notes?: KeptMelody): Promise<boolean> {
    return notes ? keepMelody(this._database(), song.uuid, notes) : Promise.resolve(false)
  }

  /**
   * Put the song's lead sheet on its row, if one was read (docs/DERIVED_CHARTS.md), where it matches the ChordPro chart or the song has it
   * already. A melody that came with no sheet to put (a chart that has its range already, and a sheet with nothing sung) is kept as it was.
   * `analysis` is what was made of the sheet already, if it was.
   */
  async _settleSheet(
    song: SongRecord,
    analysis: SheetAnalysis | undefined,
    sheet: Score | undefined,
    notes: KeptMelody | undefined
  ): Promise<KeptSheet> {
    if (!sheet || !analysis) {
      return { saved: notes ? await this._keepMelody(song, notes) : undefined }
    }
    const settled = await settleLeadSheet(this._database(), song, analysis)
    return { sheet: settled, saved: settled.saved }
  }

  /**
   * Put the song's lead sheet on its row, if one was read, for a song that is saved: where the lead sheet does not match the ChordPro chart
   * the person is asked what to keep (`decision`), and nothing is written until they say. (A song that is saved after a choice about its
   * chart, which is what this is for: the new and the identical are put together in `receiveAll`.)
   */
  async _keepSheet(
    song: SongRecord,
    chartText: string,
    sheet: Score | undefined,
    notes: KeptMelody | undefined
  ): Promise<KeptSheet> {
    const analysis = sheet
      ? await analyseLeadSheet(this._database(), song, chartText, sheet)
      : undefined
    if (analysis?.differs && !analysis.unchanged) {
      return { decision: { analysis, pick: 'both' } }
    }
    return this._settleSheet(song, analysis, sheet, notes)
  }

  /** The library's record of where a song is from said a file, or nothing, and the chart is SongSelect's: it catches up. True if it did. */
  async _catchUpSource(existing: SongRecord, origin: string | undefined): Promise<boolean> {
    if (origin !== SONGSELECT || !sourceToImprove(existing.importSource)) return false
    await this._database().updateSong(existing.uuid, stored => {
      stored.importSource = SONGSELECT
      stored.metadataChangedAt = new Date().toISOString()
    })
    return true
  }

  /** The person picks what to keep, not yet done */
  _pickSheet(item: ImportItem, pick: SheetPick): void {
    this._imports = this._imports.map(i =>
      i === item && i.decision ? { ...i, decision: { ...i.decision, pick } } : i
    )
  }

  /**
   * Do what the person picked for a song whose lead sheet does not match its ChordPro chart. This is where the song is saved, if it is new,
   * and where its PDF is made its own (unless only the ChordPro chart is kept: the lead sheet is not used then).
   */
  async _applySheetPick(item: ImportItem): Promise<void> {
    const { decision } = item
    if (!decision) return
    const db = this._database()
    try {
      let song = item.song
      if (item.create) {
        if (item.create.origin === SONGSELECT) await this._noteLicence(item.chordproText)
        song = await createSong(item.chordproText, item.create.options, db)
        this._created.push(song)
      }
      const settled = await settleLeadSheet(db, song, decision.analysis, decision.pick)
      const sourceSet = item.isDuplicate
        ? await this._catchUpSource(song, item.source ?? '')
        : undefined
      this._applied = true
      if (decision.pick !== 'chordpro' && item.stageId) this._staged.set(song.uuid, item.stageId)
      this._imports = this._imports.map(i =>
        i === item
          ? {
              ...i,
              song,
              create: undefined,
              sheet: settled,
              melodySaved: settled.saved,
              sourceSet: sourceSet || i.sourceSet,
              decision: { ...decision, done: true },
            }
          : i
      )
    } catch (error) {
      console.error('[Import] Failed to import a song:', error)
      this._showError(
        failedWith(
          error,
          t('import-song-failed', { reason: errorMessage(error) }),
          t('import-song-failed-plain')
        )
      )
      return
    }
    await this._keepOnServer()
  }

  /** A song already in the library, and the same ChordPro chart: nothing is asked of the chart, and it says what the lead sheet did */
  _renderAlreadyThere(item: ImportItem) {
    if (item.auto && item.choice === 'update') {
      return html`<p class="already">${t('import-already-updated')}</p>`
    }
    if (!(item.isDuplicate && item.comparison?.verdict === 'identical')) return ''
    // (a lead sheet that waits for a choice is asked about below, not told of)
    if (isUndecided(item)) return ''
    const sheet = item.sheet
    // (a lead sheet that came and is not the song's already: the ChordPro chart is unchanged, and the sheet is not)
    if (sheet && !sheet.unchanged && sheet.outcome === 'matched') {
      return html`<p class="already">${t('import-line-chordpro-unchanged')}</p><p class="already">${t(sheet.had ? 'import-line-sheet-updated' : 'import-line-sheet-added')}</p>`
    }
    return html`<p class="already">${t('import-already-identical')}${item.sourceSet ? ` ${t('import-already-source')}` : ''}</p>`
  }

  /** What the page says of the song's melody range: the one in the chart, or why there is none */
  _renderRange(item: ImportItem) {
    // (the song and its lead sheet are as they were: there is nothing to say of the range or of what was read)
    if (item.isDuplicate && item.comparison?.verdict === 'identical' && item.sheet?.unchanged)
      return ''
    const key = keyOfChart(item.chordproText)
    const range = rangeOfChart(item.chordproText)
    const { melody } = item
    let text = ''
    if (range && key) {
      const notes = `${noteName(range.low, key, this.#names)}–${noteName(range.high, key, this.#names)}`
      text = t(
        item.rangeSetByHand
          ? 'import-range-by-hand'
          : item.leadSheet === 'read'
            ? 'import-range-lead-sheet'
            : 'import-range',
        { notes, key }
      )
    } else if (item.leadSheet === 'other-key' && melody) {
      text = t('import-range-other-key', {
        signature: describeSignature(melody.keySignature),
        key: String(key),
      })
    } else if (item.leadSheet === 'no-melody') {
      text = t('import-range-no-melody')
    } else if (item.leadSheet === 'unreadable') {
      text = t('import-range-unreadable')
    } else if (item.source === 'songselect') {
      text = t('import-range-none')
    }
    const settable = !range && key && this._canSetRange(item)
    const kept = this._melodyKept(item)
    return html`${text ? html`<p class="range">${text}</p>` : ''}${kept ? html`<p class="range">${kept}</p>` : ''}${text && melody && key ? this._renderHowRead(melody, key) : ''}${settable ? this._renderRangePickers(item, key) : ''}`
  }

  /** What the page says of the lead sheet's whole melody: kept with the song, or why it is not (docs/LEAD_SHEETS.md) */
  _melodyKept(item: ImportItem): string {
    if (item.melodySaved === false) {
      return t('import-melody-not-saved')
    }
    const outcome = item.sheet?.outcome
    if (outcome === 'both') return t('import-sheet-saved-both')
    if (outcome === 'chordpro') return t('import-sheet-saved-chordpro')
    if (outcome === 'sheet') return t('import-sheet-saved-sheet')
    if (item.notes || item.sheet) {
      return t('import-melody-kept')
    }
    // (a range read from the lead sheet always comes with its notes)
    return ''
  }

  /** Whether the page is about this one song, which is in the library as it is to stay, and has no range */
  _canSetRange(item: ImportItem): boolean {
    return this._imports.length === 1 && !isUnresolved(item) && item.choice !== 'use-existing'
  }

  /** Two pickers of notes (named as the key names them), for a song with no lead sheet to read them from */
  _renderRangePickers(item: ImportItem, key: string) {
    const wrong = this._low > this._high
    return html`
      <details class="range-set">
        <summary>${t('import-range-set')}</summary>
        <div class="range-editor">
          ${rangePickers(
            key,
            this._low,
            this._high,
            midi => (this._low = midi),
            midi => (this._high = midi),
            this.#names
          )}
          <button
            class="btn"
            type="button"
            ?disabled=${wrong}
            @click=${() => this._setRange(item, key)}
          >
            ${t('import-range-save')}
          </button>
        </div>
        <div>${t('import-range-note', { key })}</div>
        ${wrong ? html`<div class="range-error" role="alert">${t('import-range-wrong')}</div>` : ''}
      </details>
    `
  }

  /** Put the range the person set in the song's chart */
  async _setRange(item: ImportItem, key: string): Promise<void> {
    const range = { low: this._low, high: this._high }
    try {
      await setSongRange(item.song.uuid, range, this._database())
    } catch (error) {
      console.error('[Import] Could not save the range:', error)
      toast(t('toast-range-save-failed'), {
        kind: 'error',
        details: errorMessage(error),
        action: { label: t('action-try-again'), run: () => void this._setRange(item, key) },
      })
      return
    }
    // (it is only offered when the page is about this one song)
    this._imports = [
      { ...item, chordproText: withRange(item.chordproText, range, key), rangeSetByHand: true },
    ]
  }

  /** What was read from a lead sheet, and where its lowest and highest notes are, to check it by */
  _renderHowRead(melody: MelodyRead, key: string) {
    const leftOut = [
      melody.instrumental && t('import-left-instrumental', { count: melody.instrumental }),
      melody.unsung && t('import-left-unsung', { count: melody.unsung }),
    ].filter(Boolean)
    return html`
      <details class="range-how">
        <summary>${t('import-how-read')}</summary>
        <ul>
          <li>
            ${
              leftOut.length
                ? t('import-read-left-out', {
                    bars: melody.bars,
                    notes: melody.notes,
                    left: new Intl.ListFormat('en').format(leftOut as string[]),
                  })
                : t('import-read', { bars: melody.bars, notes: melody.notes })
            }
          </li>
          <li>${t('import-read-key', { signature: describeSignature(melody.keySignature), key })}</li>
          <li>${t('import-read-lowest', { note: noteName(melody.low, key, this.#names), bar: melody.lowAt })}</li>
          <li>${t('import-read-highest', { note: noteName(melody.high, key, this.#names), bar: melody.highAt })}</li>
        </ul>
      </details>
    `
  }

  _showError(message: string): void {
    this._error = message
    this._state = 'pick'
  }

  /** Go to url, unless an imported listener prevents it */
  async _finish(url: string): Promise<void> {
    // (what was imported is found in its own space from its id: no space is switched to)
    const event = new SongImportedEvent(url)
    if (!this.dispatchEvent(event)) return
    goTo(url)
  }

  async _addToSetlist(setlistId: string): Promise<void> {
    try {
      const db = this._database()
      const saved = await db.updateSetlist(setlistId, setlist => {
        for (const { song, key, sheet } of this._imports) {
          // (a song kept as two versions: the one the person picked)
          const version = this._version === 'sheet' ? sheet?.version : undefined
          setlist.songs.push({
            order: setlist.songs.length,
            songId: song.id,
            songUuid: version?.uuid ?? song.uuid,
            key: version?.key ?? key ?? null,
            tempo: null,
            notes: '',
          })
        }
        setlist.modifiedDate = new Date().toISOString()
      })
      if (!saved) throw new Error('Setlist not found')
      await this._finish(`/setlist/${setlistId}`)
    } catch (error) {
      console.error('[Import] Error:', error)
      this._showError(
        failedWith(
          error,
          t('import-save-failed', { reason: errorMessage(error) }),
          t('import-save-failed-plain')
        )
      )
    }
  }

  _addToChosenSetlist(): void {
    const select = this._setlistSelect.value
    if (select) this._askVersion(() => void this._addToSetlist(select.value))
  }

  _libraryOnly(): void {
    // The songs were saved to the library when they arrived
    const [first, ...rest] = this._imports
    void this._finish(rest.length ? '/songs' : `/songs/${first.song.uuid}`)
  }

  /** Open the new setlist form with defaults: next Sunday morning, led by you */
  async _openNewSetlist(): Promise<void> {
    const { people, me, askWho } = await getSpacePeople(this._database())
    const date = toLocalDateString(getNextSunday())
    this._people = people
    this._meId = me?.id ?? null
    this._askWho = askWho
    this._newSetlist = {
      date,
      time: '10:30',
      type: determineSetlistType(date, ''),
      name: '',
      leaderId: me?.id || '',
    }
    await this.updateComplete
    this._newSetlistModal()?.show()
  }

  /** The person said which of the people they are: it is kept, and they become the default leader if none is chosen */
  async _identify(event: SetlistDetailsIdentifyEvent): Promise<void> {
    event.stopPropagation()
    await identifyMe(this._database(), event.personId)
    const { people, me, askWho } = await getSpacePeople(this._database())
    this._people = people
    this._meId = me?.id ?? null
    this._askWho = askWho
    if (me && this._newSetlist && !this._newSetlist.leaderId) {
      this._newSetlist = { ...this._newSetlist, leaderId: me.id }
    }
  }

  async _createSetlist(event: SetlistDetailsSaveEvent): Promise<void> {
    event.stopPropagation()
    const setlist = createSetlist({
      ...(await settleLeader(this._database(), event.details)),
      createdBy: (await getSignedInUser())?.email,
    })
    try {
      // biome-ignore lint/plugin: a new setlist, with no stored one to write over
      await this._database().saveSetlist(setlist)
    } catch (error) {
      console.error('[Import] Error creating setlist:', error)
      this._newSetlistModal()?.close()
      this._showError(
        failedWith(
          error,
          t('import-setlist-failed', { reason: errorMessage(error) }),
          t('import-setlist-failed-plain')
        )
      )
      return
    }
    this._newSetlistModal()?.close()
    await this._addToSetlist(setlist.id)
  }

  _newSetlistModal(): AppModal | undefined {
    return this._newSetlistModalRef.value
  }

  /** The library's database, once something has been imported */
  _database(): ChordlessDB {
    if (!this._db) throw new Error('Nothing has been imported yet')
    return this._db
  }

  override render() {
    // (the comparison of two charts wants the whole width)
    const comparing = this._imports.some(item => isUnresolved(item))
    return html`<div class="page ${comparing ? 'wide' : ''}">${this._renderSpacePicker()}${this._renderUnmatched()}${this._renderState()}</div>`
  }

  _renderState() {
    // (importing finds songs on SongSelect and keeps them on Chordless: with no connection there is nothing to do here)
    if (this._state === 'pick' && !this._online)
      return html`<p class="status" role="status" id="import-offline">${t('import-offline')}</p>`
    if (this._state === 'pick') return this._renderPick()
    const several = this._imports.length > 1
    const unresolved = this._imports.filter(item => isUnresolved(item))
    const undecided = this._imports.filter(item => isUndecided(item))
    return html`
      <h2>${several ? t('import-done-many', { count: this._imports.length }) : this._headingOf(this._imports[0])}</h2>
      ${this._applying ? html`<p class="status" role="status">${this._applying}</p>` : ''}
      ${several ? this._renderSongList() : unresolved.length ? '' : this._renderAlreadyThere(this._imports[0])}
      ${several ? '' : unresolved.length ? '' : this._renderRange(this._imports[0])}
      ${
        this._skipped.length
          ? html`<p class="status error">${t('import-skipped', { skipped: this._skipped.join(', ') })}</p>`
          : ''
      }
      ${unresolved.length ? renderDuplicates(unresolved, this._imports.length, this._duplicateActions) : undecided.length ? undecided.map((item, index) => renderSheetChoice(item, index, this._sheetActions)) : this._renderChoices()}
      <app-modal ${ref(this._versionModalRef)} heading=${t('import-which-version')}>
        <p>${t('import-which-version-help')}</p>
        <div class="version-choices">
          <button class="btn primary version-chordpro" @click=${() => this._chooseVersion('chordpro')}>
            ${t('import-version-chordpro')}
          </button>
          <button class="btn primary version-sheet" @click=${() => this._chooseVersion('sheet')}>
            ${t('import-version-sheet')}
          </button>
        </div>
      </app-modal>
      <app-modal ${ref(this._newSetlistModalRef)} heading=${t('setlist-create-heading')}>
        ${
          this._newSetlist
            ? html`
              <setlist-details-form
                .setlist=${this._newSetlist}
                .people=${this._people}
                .meId=${this._meId}
                .askWho=${this._askWho}
                .allowOtherLeader=${!this._spaces.find(space => space.id === this._spaceId)?.team?.churchId}
                submit-label=${t('import-create-add-one')}
                auto-type
                @setlist-details-form:identify=${this._identify}
                @setlist-details-form:save=${this._createSetlist}
                @setlist-details-form:cancel=${() => this._newSetlistModal()?.close()}
              ></setlist-details-form>
            `
            : ''
        }
      </app-modal>
    `
  }

  /** What the page leads with for the one song of an import: new, or already in the library (changed or not) */
  _headingOf(item: ImportItem): string {
    if (!item.isDuplicate) return t('import-imported', { title: item.song.title })
    const sheet = item.sheet
    const changed = (sheet && !sheet.unchanged) || (item.decision && !item.decision.done)
    return t(changed ? 'import-in-library-changed' : 'import-in-library', {
      title: item.song.title,
    })
  }

  /** What the page does when the person chooses what to keep of a lead sheet that does not match */
  _sheetActions = {
    pick: (item: ImportItem, pick: SheetPick) => this._pickSheet(item, pick),
    apply: (item: ImportItem) => void this._applySheetPick(item),
  }

  /** Which space the songs go into (when there is a choice) */
  _renderSpacePicker() {
    return renderImportTarget({
      spaces: this._spaces,
      value: this._spaceId,
      disabled: this._applied,
      choose: spaceId => this._chooseSpace(spaceId),
    })
  }

  /**
   * The tab the bookmarklet opened: it is waiting for a song to arrive, and reading it (a lead
   * sheet takes a moment), so it says so, and not the ways to import by hand, which would only
   * be in the way. A failure shows them, and so does asking
   */
  _renderBookmarkletWait() {
    return html`
      <div class="bookmarklet-wait" role="status" aria-live="polite">
        <span class="spinner" aria-hidden="true"></span>
        <p>${this._progress}</p>
        <button class="btn manual" @click=${() => (this._manual = true)}>
          ${t('import-manual')}
        </button>
      </div>
    `
  }

  _renderPick() {
    if (window.opener && !this._manual && !this._error) return this._renderBookmarkletWait()
    if (this._noSheets) return this._renderAskForSheets()
    return html`
      ${
        this._busy
          ? html`<p class="status working" role="status"><span class="spinner" aria-hidden="true"></span> ${this._progress}</p>`
          : ''
      }
      ${this._error ? html`<p class="status error" role="alert">❌ ${this._error}</p>` : ''}
      <div class="choices">
        <label class="choice files">
          <span class="icon">📂</span>
          <span class="content">
            <span class="title">${t('import-files')}</span>
            <span class="subtitle">${t('import-files-text')}</span>
          </span>
          <input type="file" multiple @change=${this._onFilesChosen} />
        </label>
        <div class="choice paste">
          <div class="icon">📝</div>
          <div class="content">
            <label class="title" for="paste">${t('import-paste')}</label>
            <textarea id="paste" ${ref(this._paste)} rows="6" placeholder="{title: Amazing Grace}"></textarea>
            <button class="btn primary add" @click=${this._importPasted}>${t('import-button')}</button>
          </div>
        </div>
        <a class="choice" href="/import-setlist">
          <span class="icon">✉️</span>
          <span class="content">
            <span class="title">${t('import-email')}</span>
            <span class="subtitle">${t('import-email-text')}</span>
            ${this._waiting ? html`<span class="waiting">${t('import-email-waiting', { count: this._waiting })}</span>` : ''}
          </span>
        </a>
      </div>
      <details class="songselect">
        <summary>${t('import-songselect')}</summary>
        <songselect-help></songselect-help>
      </details>
    `
  }

  /** What came of a song, in words, for the list of songs (and for the count of them) */
  _renderSongList() {
    const list = html`
      <ol class="songs">
        ${this._imports.map(
          item =>
            html`<li>${item.song.title} <span class="subtitle">${statusOf(item)}</span>${this._renderRange(item)}</li>`
        )}
      </ol>
    `
    if (this._imports.length <= MANY_SONGS) return list
    // A long list is folded behind a count of what came of the songs: the choices that follow it
    // (the setlist to add them to) would be many screens down, past a list of 140 songs
    const counts = new Map<string, number>()
    for (const item of this._imports) {
      const status = statusOf(item)
      counts.set(status, (counts.get(status) ?? 0) + 1)
    }
    const summary = [...counts].map(([status, count]) => `${count} ${status}`).join('; ')
    return html`
      <p class="songs-summary">${summary}</p>
      <details class="songs-detail">
        <summary>${t('import-show-songs', { count: this._imports.length })}</summary>
        ${list}
      </details>
    `
  }

  /**
   * Make one choice for the duplicates that are not decided yet, as a long list of them has no
   * time for each
   */
  _pickAll(pick: DuplicateChoice): void {
    this._imports = this._imports.map(item => (isUnresolved(item) ? { ...item, pick } : item))
  }

  /** What the choices about songs the library has do on this page */
  _duplicateActions: DuplicateActions = {
    pick: (item, pick) => this._pick(item, pick),
    pickAll: pick => this._pickAll(pick),
    apply: items => void this._applyPicks(items),
    range: item => this._renderRange(item),
  }

  /** Pick what to do with one duplicate (done when "Import" is pressed) */
  _pick(item: ImportItem, pick: DuplicateChoice): void {
    this._imports = this._imports.map(i => (i === item ? { ...i, pick } : i))
  }

  /** Do what is picked for each duplicate, and go on to where to put the songs */
  async _applyPicks(items: ImportItem[]): Promise<void> {
    try {
      await this._carryOutPicks(items)
    } finally {
      this._applying = ''
    }
    await this._keepOnServer()
  }

  async _carryOutPicks(items: ImportItem[]): Promise<void> {
    const todo = items.filter((item): item is ImportItem & { pick: DuplicateChoice } =>
      Boolean(item.pick)
    )
    for (const [index, item] of todo.entries()) {
      // (a long list takes a while: it says how far it has got)
      if (todo.length > 1)
        this._applying = t('import-progress', { n: index + 1, total: todo.length })
      const incoming = { importSource: item.source ?? '', importUser: item.importUser }
      const label = item.label?.trim() || undefined
      const db = this._database()
      try {
        let song = item.song
        if (item.pick === 'update')
          song = await replaceSong(item.song.uuid, item.chordproText, incoming, db)
        else if (item.pick === 'as-original') {
          song = (await importAsOriginal(item.song.uuid, item.chordproText, incoming, label, db))
            .added
        } else if (item.pick === 'as-variant') {
          // (the library's chart stays the song the setlists see; the new variant is its own)
          song = await importAsVariant(item.song.uuid, item.chordproText, incoming, label, db)
        }
        // (the melody is kept with the song whichever chart is taken: a lead sheet may have changed)
        const kept = await this._keepSheet(song, item.chordproText, item.sheetScore, item.notes)
        // (a lead sheet that waits for a choice has its PDF made the song's when it is chosen)
        if (item.stageId && !kept.decision) this._staged.set(song.uuid, item.stageId)
        this._applied = true
        this._setChoice(item, item.pick, song, { sheet: kept.sheet, decision: kept.decision })
      } catch (error) {
        console.error('[Import] Failed to import a duplicate:', error)
        this._showError(
          failedWith(
            error,
            t('import-song-failed', { reason: errorMessage(error) }),
            t('import-song-failed-plain')
          )
        )
        return
      }
    }
  }

  _setChoice(
    item: ImportItem,
    choice: DuplicateChoice,
    song: SongRecord = item.song,
    more: Partial<ImportItem> = {}
  ): void {
    this._imports = this._imports.map(i => (i === item ? { ...i, choice, song, ...more } : i))
  }

  /** Whether the page is about one song that was kept as two versions, so that adding it to a setlist needs to know which */
  _hasTwoVersions(): boolean {
    return this._imports.length === 1 && Boolean(this._imports[0]?.sheet?.version)
  }

  /** Ask which of a song's two versions is wanted, and then do what was asked (a setlist is the only place that needs to know) */
  _askVersion(next: () => void): void {
    if (!this._hasTwoVersions()) {
      next()
      return
    }
    this._afterVersion = next
    this._versionModal()?.show()
  }

  _chooseVersion(version: 'chordpro' | 'sheet'): void {
    this._version = version
    this._versionModal()?.close()
    const next = this._afterVersion
    this._afterVersion = null
    next?.()
  }

  _versionModal(): AppModal | undefined {
    return this._versionModalRef.value
  }

  _renderChoices() {
    // (songs are saved when they arrive, and the button only goes to them: with every song already
    // in the library as it is, there is nothing to save, but there is still a way on: to the library)
    const nothingToKeep = this._imports.every(item => item.comparison?.verdict === 'identical')
    // (a setlist is for one song, which may have two versions: several songs at once go to the library)
    const single = this._imports.length === 1
    return html`
      <div class="choices">
        ${
          single && this._setlists.length
            ? html`
              <div class="choice add-to-setlist">
                <div class="icon">📋</div>
                <div class="content">
                  <label class="title" for="setlist">${t('import-add-to-setlist')}</label>
                  <div class="setlist-picker">
                    <select id="setlist" ${ref(this._setlistSelect)}>
                      ${this._setlists.map(setlist => {
                        const date = formatSetlistDate(setlist.date, 'short')
                        return html`<option value=${setlist.id}>
                          ${setlist.name ? `${date} - ${setlist.name}` : date}
                        </option>`
                      })}
                    </select>
                    <button class="btn primary add" @click=${this._addToChosenSetlist}>${t('import-add')}</button>
                  </div>
                </div>
              </div>
            `
            : ''
        }
        ${
          single
            ? html`
              <button class="choice new-setlist" @click=${() => this._askVersion(() => void this._openNewSetlist())}>
                <span class="icon">➕</span>
                <span class="content">
                  <span class="title">${t('setlist-create-heading')}</span>
                  <span class="subtitle">${t('import-fresh-one')}</span>
                </span>
              </button>
            `
            : ''
        }
        <button class="choice library-only" @click=${this._libraryOnly}>
          <span class="icon">${nothingToKeep ? '📚' : '💾'}</span>
          <span class="content">
            <span class="title">${nothingToKeep ? t('import-go-library') : t('import-save-library')}</span>
            <span class="subtitle">
              ${
                nothingToKeep
                  ? t(this._imports.length > 1 ? 'import-nothing-many' : 'import-nothing-one')
                  : t('import-no-setlist')
              }
            </span>
          </span>
        </button>
      </div>
    `
  }
}

customElements.define('song-import', SongImport)

declare global {
  interface HTMLElementTagNameMap {
    'song-import': SongImport
  }
}

declare global {
  interface GlobalEventHandlersEventMap {
    [SongImportedEvent.type]: SongImportedEvent
  }
}
