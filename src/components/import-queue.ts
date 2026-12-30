import { css, html, LitElement, nothing, type PropertyValues } from 'lit'
import { createRef, type Ref, ref } from 'lit/directives/ref.js'
import { isAuthenticated } from '../js/account/google-auth.ts'
import { TeamError } from '../js/account/worker-call.ts'
import { workerConnection } from '../js/account/worker-connection.ts'
import { goTo } from '../js/app/navigation.ts'
import { type SongDetails, songDetailsToChordpro } from '../js/chart/lyrics-chordpro.ts'
import type { Space } from '../js/data-types.ts'
import { type ChordlessDB, openSpace } from '../js/db.ts'
import { type ChartInfo, parseChartText, songOfChart } from '../js/import/email-setlist.ts'
import { matchLibrary } from '../js/import/import-plan.ts'
import { libraryForMatching } from '../js/import/import-setlist.ts'
import { IncomingSongsEvent, keepIncoming, takeIncoming } from '../js/import/incoming-songs.ts'
import { hasWithSheet } from '../js/import/read-import.ts'
import { saveReady } from '../js/import/save-ready.ts'
import type { Look } from '../js/import/save-waiting.ts'
import { type SavedSong, savedSongsUrl } from '../js/import/saved-songs.ts'
import { type SongFileToAdd, songImports } from '../js/import/song-imports.ts'
import { keepOnServer, NoStagingError, stagePdf } from '../js/import/stage-pdf.ts'
import { WaitingImportsEvent, waitingImports } from '../js/import/waiting-imports.ts'
import {
  isPdfChart,
  type Need,
  needOf,
  type SongPart,
  type WaitingSong,
} from '../js/import/waiting-song.ts'
import { SONGSELECT_ORIGIN, songSelectLink } from '../js/library/songselect-link.ts'
import { rich } from '../js/rich-text.ts'
import { importTargetOf } from '../js/spaces/default-space.ts'
import { getSignedInUser } from '../js/spaces/people.ts'
import { ensureDefaultSpace, isOneOfMine, listSpaces } from '../js/spaces/space.ts'
import { t } from '../js/text.ts'
import { toast } from '../js/toast.ts'
import { errorMessage, failedWith } from '../js/utils/errors.ts'
import type { MatchedChart } from './chart-match.ts'
import { renderImportTarget } from './import-target.ts'
import { buttonStyles, fieldStyles, spinnerStyles } from './shared-styles.ts'
import './chart-match.ts'
import './open-songselect.ts'
import './songselect-help.ts'
import './status-message.ts'
import './why-both.ts'

/** How many files are sent at once */
const AT_ONCE = 4

const isPdf = (file: File) => file.type === 'application/pdf' || /\.pdf$/i.test(file.name)

/** What a file plainly is, where that is not a song (ChordPro has no registered type, so it is known only by what it is not) */
const NOT_A_SONG = /^(image|audio|video|font)\/|^application\/(zip|json)/

/** A song as the bookmarklet sends it (songselect-bookmarklet.ts) */
interface SongSelectSong {
  chordproText?: string
  /** SongSelect's details for a song it has no ChordPro for: its lyrics are made into a minimal chart (lyrics-chordpro.ts) */
  songDetails?: SongDetails
  metadata?: {
    title?: string
    ccliNumber?: string | null
    /** The key picked on SongSelect's page, to start from for a setlist: the chart is in the song's own. Null for none */
    pickedKey?: string | null
    /** The files SongSelect does not have for the song */
    lacks?: SongPart[]
  }
  /** The song's lead sheet (a PDF), in the chart's key */
  leadSheet?: ArrayBuffer
}

/** A file that was not taken, and why */
interface Refused {
  name: string
  reason: string
}

/**
 * The songs that were not saved with the others, and why, in the library that was chosen. It is kept while the app is open, as the person
 * is asked about a setlist for the others, and then comes back to these
 */
let looked: { spaceId: string; why: ReadonlyMap<string, Look> } = { spaceId: '', why: new Map() }

/** Run a job for each item, a few at a time */
async function each<T>(items: T[], run: (item: T) => Promise<void>): Promise<void> {
  const left = [...items]
  const worker = async () => {
    for (let item = left.shift(); item !== undefined; item = left.shift()) await run(item)
  }
  await Promise.all(Array.from({ length: AT_ONCE }, worker))
}

/**
 * The songs waiting to be imported (docs/IMPORT_WIZARD.md, "The queue"), and the ways to add to them: files, pasted text, what is shared
 * to the app, and the SongSelect bookmarklet, whose page this is. They wait on the server under the person's account, so they are the same
 * on each of their devices, and nothing here is in a library. Each says what it still needs, and has a way to add it.
 *
 * Usage:
 *   <import-queue></import-queue>
 */
export class ImportQueue extends LitElement {
  static override properties = {
    _songs: { state: true },
    _signedIn: { state: true },
    _online: { state: true },
    _failed: { state: true },
    _adding: { state: true },
    _refused: { state: true },
    _removing: { state: true },
    _look: { state: true },
    _saving: { state: true },
    _noneSaved: { state: true },
    _spaces: { state: true },
    _spaceId: { state: true },
    _oldBookmark: { state: true },
    _fromBookmarklet: { state: true },
    _charts: { state: true },
    _emails: { state: true },
    _have: { state: true },
  }

  /** Those waiting, newest first: null until they are known */
  declare _songs: WaitingSong[] | null
  declare _signedIn: boolean
  declare _online: boolean
  /** Why the list could not be read */
  declare _failed: string
  /** How many files are being sent, and how many have been */
  declare _adding: { done: number; total: number } | null
  declare _refused: Refused[]
  /** The id of the song × was pressed on: it is asked about before it goes */
  declare _removing: string | null
  /** The chord sheets' PDFs of songs the library has with their lead sheet, by id: they need nothing */
  declare _have: ReadonlySet<string>
  /** The songs that were not saved with the others, and why each is to be looked at */
  declare _look: ReadonlyMap<string, Look>
  /** How many songs are being saved, and how many have been */
  declare _saving: { done: number; total: number } | null
  /** The last press saved none: each is to be looked at */
  declare _noneSaved: boolean
  /** The libraries they can be saved in, and the one they are to be */
  declare _spaces: Space[]
  declare _spaceId: string
  /** The song that came last is from a bookmark that has to be set up again */
  declare _oldBookmark: boolean
  /** A song is coming from the bookmarklet: the person has said which song, and is not asked how to add one */
  declare _fromBookmarklet: boolean
  /** The PDF charts that came, which are not kept: each with the song it may be */
  declare _charts: MatchedChart[]
  /** How many setlists from email wait to be made */
  declare _emails: number
  _db: ChordlessDB | null = null

  /** The Worker's calls, and whether the person is signed in (a test gives its own) */
  api: typeof songImports = songImports
  signedIn: () => Promise<boolean> = isAuthenticated
  /** What sends the songs that are saved to the server (a test gives its own) */
  keep = keepOnServer
  /** Has the Worker read a PDF chart (a test gives its own) */
  stage: typeof stagePdf = stagePdf

  #paste: Ref<HTMLTextAreaElement> = createRef()
  /** How many times this page has changed the list */
  #changes = 0

  static override styles = [
    buttonStyles,
    fieldStyles,
    spinnerStyles,
    css`
      :host {
        display: block;
        flex: 1;
        min-height: 0;
        overflow-y: auto;
        color: var(--text-color);
      }

      .page {
        max-width: 600px;
        margin: 0 auto;
        padding: 1.5rem 1rem;
        overflow-wrap: anywhere;
      }

      h2 {
        margin: 1.5rem 0 0.5rem;
        font-size: var(--font-ui);
      }

      p {
        margin: 0 0 0.75rem;
      }

      a {
        color: var(--color-primary, #2477ad);
      }

      .quiet {
        font-size: var(--font-ui-small);
        color: var(--text-secondary);
      }

      .working {
        display: flex;
        align-items: center;
        gap: 0.5rem;
      }

      .refused {
        margin-bottom: 1rem;
        padding: 0.75rem 1rem;
        border-left: 4px solid var(--color-danger, #e74c3c);
        border-radius: 4px;
        background: color-mix(in srgb, var(--color-danger, #e74c3c) 10%, transparent);
        font-size: var(--font-ui-small);
      }

      .refused ul {
        margin: 0.25rem 0 0;
        padding-left: 1.25rem;
      }

      .songs {
        margin: 0;
        padding: 0;
        list-style: none;
      }

      .songs li {
        padding: 0.75rem 0;
        border-top: 1px solid var(--tint-border);
      }

      .head {
        display: flex;
        align-items: flex-start;
        gap: 0.5rem;
      }

      .save-all {
        margin-bottom: 1rem;
      }

      .save-all p {
        margin: 0.5rem 0 0;
      }

      .space-picker {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 0.5rem;
        margin-bottom: 0.75rem;
        font-size: var(--font-ui-small);
      }

      .space-picker select {
        flex: 1;
        min-width: 0;
      }

      .saved {
        font-weight: 600;
      }

      .title {
        flex: 1;
        min-width: 0;
        font-weight: 600;
      }

      /* (big enough to tap, and no taller than its line looks) */
      .remove {
        width: 2.75rem;
        height: 2.75rem;
        margin: -0.6rem -0.6rem -0.6rem 0;
        padding: 0;
        border: none;
        border-radius: 4px;
        background: none;
        color: var(--text-secondary);
        font: inherit;
        font-size: 1.5rem;
        line-height: 1;
        cursor: pointer;
      }

      .need {
        color: var(--text-color);
      }

      .need::before {
        content: '';
        display: inline-block;
        width: 0.6em;
        height: 0.6em;
        margin-right: 0.4em;
        border-radius: 50%;
        background: var(--color-warning, #f39c12);
      }

      .actions {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 0.5rem 0.75rem;
        margin-top: 0.5rem;
        font-size: var(--font-ui-small);
      }

      .actions .btn {
        padding: 0.5rem 1rem;
        font-size: var(--font-ui-small);
      }

      .way {
        margin-top: 0.75rem;
        padding: 0 1rem;
        border: 1px solid var(--border-color);
        border-radius: 6px;
      }

      .way[open] {
        padding-bottom: 1rem;
        border-color: var(--color-info);
      }

      .way > summary {
        padding: 0.8rem 0;
      }

      .way > summary .quiet {
        display: block;
        font-weight: normal;
      }

      .way > div + div {
        margin-top: 1rem;
      }

      .way textarea {
        min-height: 6rem;
        margin: 0.25rem 0 0.5rem;
        font-family: monospace;
        resize: vertical;
      }

      .way .bookmarklet {
        margin: 0 0 0.75rem;
      }

      .way open-songselect {
        margin-bottom: 0.75rem;
      }

      .email {
        margin-top: 1.5rem;
      }

      .more {
        margin-top: 1.5rem;
        padding-top: 0.75rem;
        border-top: 1px solid var(--tint-border);
      }

      summary {
        padding: 0.4rem 0;
        font-weight: 600;
        cursor: pointer;
      }

      .remove:focus-visible,
      label.btn:focus-within,
      summary:focus-visible {
        outline: 2px solid var(--focus-ring, #3498db);
        outline-offset: 2px;
      }

      /* (hidden from sight and not from the keyboard, which the label's button then has) */
      label.btn {
        position: relative;
      }

      input[type='file'] {
        position: absolute;
        width: 1px;
        height: 1px;
        opacity: 0;
      }
    `,
  ]

  constructor() {
    super()
    this._songs = null
    this._signedIn = true
    this._online = navigator.onLine
    this._failed = ''
    this._adding = null
    this._refused = []
    this._removing = null
    this._look = looked.why
    this._saving = null
    this._noneSaved = false
    this._spaces = []
    this._spaceId = looked.spaceId
    this._oldBookmark = false
    this._fromBookmarklet = false
    this._charts = []
    this._emails = waitingImports.waiting.length
    this._have = new Set()
  }

  override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has('_songs') || changed.has('_spaceId')) void this.#lookForHave()
  }

  /** Which of the PDFs that wait for a lead sheet are of songs the library has with theirs */
  async #lookForHave(): Promise<void> {
    const songs = (this._songs ?? []).filter(song => needOf(song) === 'sheet' && isPdfChart(song))
    if (!songs.length) return
    const db = await this.#target()
    const has = await Promise.all(songs.map(song => hasWithSheet(song, db)))
    this._have = new Set(songs.filter((_, i) => has[i]).map(({ id }) => id))
  }

  override connectedCallback(): void {
    super.connectedCallback()
    window.addEventListener('online', this.#onNetwork)
    window.addEventListener('offline', this.#onNetwork)
    window.addEventListener('message', this.#onMessage)
    window.addEventListener(WaitingImportsEvent.type, this.#onEmails)
    window.addEventListener(IncomingSongsEvent.type, this.#onIncoming)
    document.addEventListener('visibilitychange', this.#onVisible)
    this._online = navigator.onLine
    void this.load()
    this.#onIncoming()
    this.#signalReady()
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback()
    window.removeEventListener('online', this.#onNetwork)
    window.removeEventListener('offline', this.#onNetwork)
    window.removeEventListener('message', this.#onMessage)
    window.removeEventListener(WaitingImportsEvent.type, this.#onEmails)
    window.removeEventListener(IncomingSongsEvent.type, this.#onIncoming)
    document.removeEventListener('visibilitychange', this.#onVisible)
  }

  #onEmails = (event: WaitingImportsEvent): void => {
    this._emails = event.waiting.length
  }

  #onNetwork = (): void => {
    this._online = navigator.onLine
    if (this._online) void this.load()
  }

  /** The person came back to the page: another device may have added to the list, or saved one */
  #onVisible = (): void => {
    if (document.visibilityState === 'visible') void this.load()
  }

  /** Ask the Worker what waits */
  async load(): Promise<void> {
    if (!this._online) return
    // (it is read once the files being sent are in it)
    if (this._adding || this._saving) return
    await this.#read()
  }

  async #read(): Promise<void> {
    try {
      this._signedIn = await this.signedIn()
      if (!this._signedIn) return
      await this.#target()
      const before = this.#changes
      const songs = await this.api.list()
      // (a song was added or removed since it was asked for: the answer may not know that)
      if (before !== this.#changes) return void (await this.#read())
      this._songs = songs
      this._failed = ''
    } catch (error) {
      console.error('[Import] Could not read the songs waiting:', error)
      this._failed = failedWith(
        error,
        t('queue-load-failed', { reason: errorMessage(error) }),
        t('queue-load-failed-plain')
      )
    }
  }

  /** The library songs are saved in, and looked for in: the default one, unless the person chose another. What is shared to the app can come before the list is read */
  async #target(): Promise<ChordlessDB> {
    this._spaces = (await listSpaces()).filter(isOneOfMine)
    if (!this._spaces.some(({ id }) => id === this._spaceId)) {
      this._spaceId = (importTargetOf(this._spaces) ?? (await ensureDefaultSpace())).id
      this._look = new Map()
    }
    return openSpace(this._spaceId)
  }

  // ---- the ways in ----

  /** Tell the bookmarklet's page (our opener) that we can take the song */
  #signalReady(): void {
    try {
      window.opener?.postMessage({ type: 'CHORDLESS_READY' }, SONGSELECT_ORIGIN)
    } catch {
      // The opener has gone, or isn't the page we were told of: it has nothing to be told
    }
  }

  #onMessage = (event: MessageEvent): void => {
    if (event.origin !== SONGSELECT_ORIGIN) return
    if (event.data?.type === 'CHORDLESS_IMPORT') void this.addFromSongSelect(event.data.data)
    else if (event.data?.type === 'CHORDLESS_IMPORT_FAILED') {
      // (what the bookmarklet says went wrong is for whoever wrote it: kept for the console)
      console.warn('[Import] SongSelect failed:', event.data.data?.message)
      this._refused = [
        { name: t('queue-from-songselect'), reason: t('import-songselect-failed-plain') },
      ]
    }
  }

  #onIncoming = (): void => {
    void takeIncoming().then(async incoming => {
      if (!incoming) return
      // (it is there still when the person comes back from signing in)
      if (!(await this.signedIn())) return keepIncoming(incoming)
      if (incoming.files.length) void this.addFiles(incoming.files)
      if (incoming.text.trim()) void this.addText(incoming.text, t('import-name-shared'))
    })
  }

  /** A song from the bookmarklet: its chart, then its lead sheet, put in the same song. One with all it needs goes straight to its steps */
  async addFromSongSelect(song: SongSelectSong): Promise<void> {
    this._fromBookmarklet = true
    try {
      const id = await this.#takeFromSongSelect(song)
      const taken = this._songs?.find(song => song.id === id)
      // (one that needs something, or that this page has something to say of, is seen here first. The person may have gone on already)
      const hasNews = this._oldBookmark || this._refused.length > 0
      if (taken && !needOf(taken) && !hasNews && this.isConnected) void goTo(`/import-song/${id}`)
    } finally {
      this._fromBookmarklet = false
    }
  }

  /** Put it on the list: the id it waits under, or undefined if it was not taken */
  async #takeFromSongSelect(song: SongSelectSong): Promise<string | undefined> {
    const { title, ccliNumber, pickedKey, lacks } = song.metadata ?? {}
    // (a bookmark keeps the code it was made with: one that does not say which key was picked asked for the chart in it)
    this._oldBookmark = pickedKey === undefined
    const chart =
      song.chordproText || (song.songDetails && songDetailsToChordpro(song.songDetails)) || ''
    const songSelect = { title, ccli: ccliNumber, pickedKey, ...(lacks && { lacks }) }
    const name = title || t('queue-from-songselect')
    let id: string | undefined
    await this.#adding(song.leadSheet ? 2 : 1, async add => {
      id = (await add(name, () => ({ part: 'chart', content: chart, songSelect })))?.id
      const { leadSheet } = song
      if (leadSheet)
        await add(name, () => ({ part: 'sheet', content: leadSheet, into: id, songSelect }))
    })
    return id
  }

  async addText(content: string, name: string): Promise<void> {
    await this.#adding(1, async add => {
      await add(name, () => ({ part: 'chart', content, name }))
    })
  }

  /**
   * Files the person chose, or that were shared to the app: `into` the waiting song they are for, or said to be `fromSongSelect`. For any
   * other the Worker goes by what is in them
   */
  async addFiles(
    files: File[],
    { into, fromSongSelect = false }: { into?: string; fromSongSelect?: boolean } = {}
  ): Promise<void> {
    const songs = files.filter(file => !NOT_A_SONG.test(file.type) && !/\.json$/i.test(file.name))
    const others = files.filter(file => !songs.includes(file))
    if (!songs.length) this._refused = []
    else
      await this.#adding(songs.length, async add => {
        // (the charts first: a lead sheet then finds its song, and is not one of its own)
        for (const pdfs of [false, true])
          await each(
            songs.filter(file => isPdf(file) === pdfs),
            async file => {
              await add(file.name, async () => ({
                part: pdfs ? 'sheet' : 'chart',
                content: pdfs ? await file.arrayBuffer() : await file.text(),
                name: file.name,
                into,
                ...(fromSongSelect && { songSelect: {} }),
              }))
            }
          )
      })
    if (others.length)
      this._refused = [
        ...this._refused,
        ...others.map(({ name }) => ({ name, reason: t('queue-not-a-song') })),
      ]
  }

  /** Send files, saying how far it has got: each that is taken is in the list at once, and each that is not says why */
  async #adding(
    total: number,
    run: (
      add: (
        name: string,
        file: () => SongFileToAdd | Promise<SongFileToAdd>
      ) => Promise<WaitingSong | undefined>
    ) => Promise<void>
  ): Promise<void> {
    this._refused = []
    // (more can be added while some are being sent)
    const before = this._adding ?? { done: 0, total: 0 }
    this._adding = { ...before, total: before.total + total }
    await run(async (name, file) => {
      let taken: WaitingSong | undefined
      let sent: SongFileToAdd | undefined
      try {
        sent = await file()
        taken = await this.api.add(sent)
        this.#put(taken)
      } catch (error) {
        // (a PDF that is no lead sheet may be a chart that somebody sent: the library may have its song)
        const isChart = error instanceof TeamError && error.status === 422 && sent?.part === 'sheet'
        if (isChart && !sent?.into && (await this.#matchChart(name, sent?.content as ArrayBuffer)))
          return this.#oneDone()
        console.error('[Import] A file was not taken:', error)
        const reason = failedWith(error, errorMessage(error), t('queue-add-failed-plain'))
        this._refused = [...this._refused, { name, reason }]
      }
      this.#oneDone()
      return taken
    })
    // (what waited before is there too, if it was not known yet)
    if (!this._adding) await this.load()
  }

  /** One more of the files being sent is done with */
  #oneDone(): undefined {
    const { done, total } = this._adding as { done: number; total: number }
    this._adding = done + 1 < total ? { done: done + 1, total } : null
  }

  /** What a PDF chart says of itself: read by the Worker, or from its file's name for a library that is on this device alone */
  async #readChart(space: Space | undefined, pdf: ArrayBuffer, name: string): Promise<ChartInfo> {
    try {
      return (await this.stage(space, pdf, name, workerConnection())).chart
    } catch (error) {
      if (error instanceof NoStagingError) return parseChartText('', name)
      throw error
    }
  }

  /** Find the library's song for a PDF chart: whether it could be read and looked for */
  async #matchChart(name: string, pdf: ArrayBuffer): Promise<boolean> {
    try {
      this._db = await this.#target()
      const space = this._spaces.find(({ id }) => id === this._spaceId)
      const song = songOfChart(await this.#readChart(space, pdf, name))
      const match = matchLibrary(song, await libraryForMatching(this._db))
      this._charts = [...this._charts, { song, match }]
      return true
    } catch (error) {
      console.error('[Import] Could not look for the song of a chart:', error)
      return false
    }
  }

  /** A song as it now is, in its place in the list, or at the top */
  #put(song: WaitingSong): void {
    this.#changes++
    const songs = this._songs ?? []
    const at = songs.findIndex(({ id }) => id === song.id)
    // (two of its files sent at once can be answered in the other order)
    if (at >= 0 && (songs[at] as WaitingSong).version > song.version) return
    this._songs = at < 0 ? [song, ...songs] : songs.with(at, song)
  }

  #chosen(event: Event, how?: { into?: string; fromSongSelect?: boolean }): void {
    const input = event.target as HTMLInputElement
    const files = [...(input.files as FileList)]
    input.value = '' // so choosing the same files again still adds them
    if (files.length) void this.addFiles(files, how)
  }

  #pasted(): void {
    const area = this.#paste.value as HTMLTextAreaElement
    if (!area.value.trim()) return
    void this.addText(area.value, t('import-name-pasted'))
    area.value = ''
  }

  async #remove(song: WaitingSong): Promise<void> {
    this._removing = null
    try {
      await this.api.remove(song.id)
      this.#changes++
      this._songs = (this._songs as WaitingSong[]).filter(({ id }) => id !== song.id)
    } catch (error) {
      console.error('[Import] Could not remove a waiting song:', error)
      toast(t('toast-queue-remove-failed', { title: song.title }), {
        kind: 'error',
        details: errorMessage(error),
        action: { label: t('action-try-again'), run: () => void this.#remove(song) },
      })
    }
  }

  /** It is somebody's own arrangement, though it has CCLI's wording in it: it is not SongSelect's, and needs no lead sheet */
  async #own(song: WaitingSong): Promise<void> {
    try {
      this.#put(await this.api.markOwn(song.id))
    } catch (error) {
      console.error('[Import] Could not mark a song as our own:', error)
      toast(t('toast-queue-own-failed', { title: song.title }), {
        kind: 'error',
        details: errorMessage(error),
        action: { label: t('action-try-again'), run: () => void this.#own(song) },
      })
    }
  }

  // ---- saving all that need no looking at ----

  /** `before` is what was saved by a press that failed on the way: they are asked about with the rest */
  async #saveAll(ids: string[], before: SavedSong[] = []): Promise<void> {
    const saved = new Map(before.map(song => [song.uuid, song]))
    this._saving = { done: 0, total: ids.length }
    this._noneSaved = false
    this._look = new Map()
    let failed = false
    try {
      const user = await getSignedInUser()
      await saveReady(ids, {
        db: await this.#target(),
        api: this.api,
        importUser: user?.name,
        keep: this.keep,
        did: (id, done) => {
          const { done: before, total } = this._saving as { done: number; total: number }
          this._saving = { done: before + 1, total }
          if (typeof done === 'string') this._look = new Map(this._look).set(id, done)
          else saved.set(done.uuid, done)
        },
      })
    } catch (error) {
      console.error('[Import] Could not save the waiting songs:', error)
      failed = true
      // (those that reached the server are off the list, and cannot be asked for again)
      const left = () => ids.filter(id => this._songs?.some(song => song.id === id))
      toast(t('toast-queue-save-failed'), {
        kind: 'error',
        details: errorMessage(error),
        action: {
          label: t('action-try-again'),
          run: () => void this.#saveAll(left(), [...saved.values()]),
        },
      })
    } finally {
      this.#changes++
      // (those that reached the server are off the list, and those that did not are still on it. It is read before this is said to be done,
      // or those that are saved would be offered again until it was)
      await this.#read()
      this._saving = null
    }
    if (failed) return
    looked = { spaceId: this._spaceId, why: this._look }
    this._noneSaved = !saved.size
    // (the person may have gone to another page while they were saved)
    if (saved.size && this.isConnected)
      void goTo(savedSongsUrl({ spaceId: this._spaceId, songs: [...saved.values()] }))
  }

  #renderSaveAll(ready: WaitingSong[]) {
    const ids = ready.filter(({ id }) => !this._look.has(id)).map(({ id }) => id)
    if (this._saving)
      return html`<p class="working" role="status">
        <span class="spinner" aria-hidden="true"></span>
        ${t('queue-saving', { n: Math.min(this._saving.done + 1, this._saving.total), total: this._saving.total })}
      </p>`
    if (ids.length < 2) return nothing
    return html`<div class="save-all">
      ${renderImportTarget({
        spaces: this._spaces,
        value: this._spaceId,
        choose: spaceId => {
          this._spaceId = spaceId
          this._look = new Map()
        },
      })}
      <button class="btn primary block all" @click=${() => this.#saveAll(ids)}>${t('queue-save-all')}</button>
      <p class="quiet">${t('queue-save-all-help')}</p>
    </div>`
  }

  #sayLook(look: Look): string {
    return {
      unsure: t('queue-look-unsure'),
      sections: t('queue-look-sections'),
      known: t('queue-look-known'),
      differ: t('queue-look-differ'),
      order: t('queue-look-order'),
    }[look]
  }

  // ---- what is shown ----

  override render() {
    return html`<div class="page">${this.#renderPage()}</div>`
  }

  #renderPage() {
    if (!this._online) return html`<p role="status" id="offline">${t('import-offline')}</p>`
    if (!this._signedIn)
      return html`<p id="signed-out">${t('queue-signed-out')}</p>
        <a class="btn primary" href="/account">${t('queue-sign-in')}</a>`
    return html`
      ${this.#renderAdding()} ${this.#renderRefused()} ${this.#renderOldBookmark()}
      ${this._charts.map(chart => html`<chart-match .chart=${chart} .db=${this._db}></chart-match>`)}
      ${
        this._failed
          ? html`<status-message state="error" message=${this._failed}>
              <button class="btn" @click=${() => this.load()}>${t('action-try-again')}</button>
            </status-message>`
          : nothing
      }
      ${this.#renderSongs()} ${this.#renderWays()}
    `
  }

  #renderAdding() {
    if (!this._adding) return nothing
    const { done, total } = this._adding
    return html`<p class="working" role="status">
      <span class="spinner" aria-hidden="true"></span>
      ${total > 1 ? t('queue-adding-many', { n: done + 1, total }) : t('queue-adding')}
    </p>`
  }

  /** The song came from a bookmark made before the original key was always asked for: it may be in the key picked on SongSelect */
  #renderOldBookmark() {
    if (!this._oldBookmark) return nothing
    return html`<p class="old-bookmark">
      ${rich('import-old-bookmark', {}, { link: words => html`<a href="/import-song" target="_blank" rel="noopener">${words}</a>` })}
    </p>`
  }

  #renderRefused() {
    if (!this._refused.length) return nothing
    return html`<div class="refused" role="alert">
      ${t('queue-refused')}
      <ul>
        ${this._refused.map(({ name, reason }) => html`<li>${name}: ${reason}</li>`)}
      </ul>
    </div>`
  }

  #renderSongs() {
    const songs = this._songs
    if (!songs) {
      if (this._failed || this._adding) return nothing
      return html`<status-message state="loading" message=${t('queue-loading')}></status-message>`
    }
    const done = this._noneSaved
      ? html`<p class="saved" role="status">${t('queue-none-saved')}</p>`
      : nothing
    if (!songs.length) return done
    const needing = songs.filter(song => needOf(song) && !this._have.has(song.id))
    const ready = songs.filter(song => !needing.includes(song))
    return html`
      ${done}
      <p class="quiet">${t('queue-intro')}</p>
      ${needing.length ? this.#renderGroup('needing', t('queue-needing', { count: needing.length }), needing) : nothing}
      ${ready.length ? this.#renderGroup('ready', t('queue-ready', { count: ready.length }), ready, this.#renderSaveAll(ready)) : nothing}
    `
  }

  #renderGroup(name: string, heading: string, songs: WaitingSong[], first: unknown = nothing) {
    return html`<section class=${name}>
      <h2>${heading}</h2>
      ${first}
      <ul class="songs">${songs.map(song => this.#renderSong(song))}</ul>
    </section>`
  }

  #renderSong(song: WaitingSong) {
    const has = this._have.has(song.id)
    const need = has ? null : needOf(song)
    const look = this._look.get(song.id)
    const removing = this._removing === song.id
    const file = (label: string, key: string | null) =>
      key ? t('queue-file-key', { file: label, key }) : label
    const files = [
      song.chart && file(t('queue-chart'), song.chart.key),
      song.sheet && file(t('queue-sheet'), song.sheet.key),
    ].filter(Boolean)
    return html`<li data-id=${song.id}>
      <div class="head">
        ${need ? html`<span class="title">${song.title}</span>` : html`<a class="title" href="/import-song/${song.id}">${song.title}</a>`}
        <button
          class="remove"
          aria-label=${t('queue-remove-named', { title: song.title })}
          aria-expanded=${removing}
          @click=${() => (this._removing = removing ? null : song.id)}
        >
          ×
        </button>
      </div>
      <div class="quiet">${files.join(' · ')}</div>
      ${need ? html`<div class="need quiet">${this.#sayNeed(need, song)}</div>` : nothing}
      ${has ? html`<div class="need quiet">${t('queue-have')}</div>` : nothing}
      ${!need && look ? html`<div class="need quiet">${this.#sayLook(look)}</div>` : nothing}
      ${
        removing || need
          ? html`<div class="actions">
              ${removing ? this.#renderRemoving(song) : this.#renderFix(need as Need, song)}
            </div>`
          : nothing
      }
      ${song.songSelect && (need === 'chart' || need === 'sheet') ? html`<why-both></why-both>` : nothing}
    </li>`
  }

  #sayNeed(need: Need, song: WaitingSong): string {
    if (need === 'chart') return t('queue-needs-chart')
    if (need === 'sheet') return t('queue-needs-sheet')
    // (it has both, and each has a key)
    const { chart, sheet } = song as { chart: { key: string }; sheet: { key: string } }
    return t('queue-needs-one-key', { chart: chart.key, sheet: sheet.key })
  }

  /** The ways to give a song what it needs: a file, and the page of SongSelect it is got from */
  #renderFix(need: Need, song: WaitingSong) {
    const label = {
      chart: t('queue-add-chart'),
      sheet: t('queue-add-sheet'),
      'one-key': t('queue-replace-file'),
    }[need]
    return html`
      <label class="btn primary add">
        ${label}
        <input
          type="file"
          accept=${need === 'sheet' ? 'application/pdf,.pdf' : nothing}
          aria-label=${t('queue-file-for', { action: label, title: song.title })}
          @change=${(event: Event) => this.#chosen(event, { into: song.id })}
        />
      </label>
      ${
        song.songSelect
          ? html`<a href=${songSelectLink(song)} target="_blank" rel="noopener">${t('import-find')}</a>`
          : nothing
      }
      ${
        need === 'sheet'
          ? html`<button class="btn own" @click=${() => this.#own(song)}>${t('queue-own')}</button>`
          : nothing
      }
    `
  }

  /** × was pressed on a song: what does it, and what does not */
  #renderRemoving(song: WaitingSong) {
    return html`
      <button class="btn danger remove-now" @click=${() => this.#remove(song)}>
        ${t('queue-remove-now')}
      </button>
      <button class="btn keep" @click=${() => (this._removing = null)}>${t('queue-keep')}</button>
    `
  }

  /** The ways to add songs: in view where none wait, and else folded under those that do */
  #renderWays() {
    if (!this._songs || this._fromBookmarklet) return nothing
    const files = (label: string, fromSongSelect: boolean) => html`<label class="btn primary files">
      ${label}
      <input type="file" multiple @change=${(event: Event) => this.#chosen(event, { fromSongSelect })} />
    </label>`
    // (one name: opening one closes the other)
    const ways = html`
      <details class="way from-songselect" name="way">
        <summary><strong>${t('queue-way-songselect')}</strong><span class="quiet">${t('queue-way-songselect-text')}</span></summary>
        <details class="bookmarklet">
          <summary>${t('import-songselect')}</summary>
          <songselect-help></songselect-help>
        </details>
        <p class="quiet">${t('queue-files-songselect')}</p>
        <open-songselect></open-songselect>
        <why-both></why-both>
        ${files(t('queue-files-both'), true)}
      </details>
      <details class="way other" name="way">
        <summary><strong>${t('queue-way-other')}</strong><span class="quiet">${t('queue-way-other-text')}</span></summary>
        <div>
          <p class="quiet">${t('queue-files-text')}</p>
          ${files(t('queue-files'), false)}
        </div>
        <div>
          <label for="paste">${t('import-paste')}</label>
          <textarea id="paste" class="field" ${ref(this.#paste)}></textarea>
          <button class="btn paste" @click=${this.#pasted}>${t('queue-paste-add')}</button>
        </div>
      </details>
      <p class="email">
        <a href="/import-setlist">${t('import-email')}</a>
        <span class="quiet">${this._emails ? t('import-email-waiting', { count: this._emails }) : t('import-email-text')}</span>
      </p>
    `
    if (!this._songs.length) return html`<h2>${t('queue-add-heading')}</h2>${ways}`
    return html`<details class="more"><summary>${t('queue-add-more')}</summary>${ways}</details>`
  }
}
customElements.define('import-queue', ImportQueue)

declare global {
  interface HTMLElementTagNameMap {
    'import-queue': ImportQueue
  }
}
