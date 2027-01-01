import { css, html, LitElement, nothing } from 'lit'
import { live } from 'lit/directives/live.js'
import { TeamError } from '../js/account/worker-call.ts'
import { type GoOptions, goTo } from '../js/app/navigation.ts'
import type { Route } from '../js/app/router.ts'
import type { Person, Setlist, SongWithContent, Space } from '../js/data-types.ts'
import { type ChordlessDB, openSpace } from '../js/db.ts'
import { isAnotherArrangement, isDifferent, sayDifferences } from '../js/import/chart-differs.ts'
import { type ComparedVersion, songOfWords, versionsLike } from '../js/import/email-chart.ts'
import { emailImports, IMPORT_ADDRESS, type WaitingImport } from '../js/import/email-imports.ts'
import {
  type ImportedSetlist,
  type ImportedSong,
  nearestSunday,
} from '../js/import/email-setlist.ts'
import { type LibrarySong, matchLibrary, type SongMatch } from '../js/import/import-plan.ts'
import {
  changesTo,
  copyFromElsewhere,
  createImportedSetlist,
  hasChanges,
  type LyricsCache,
  libraryForMatching,
  type ReviewedSong,
  updateImportedSetlist,
} from '../js/import/import-setlist.ts'
import { songImports } from '../js/import/song-imports.ts'
import { waitingImports } from '../js/import/waiting-imports.ts'
import { needOf } from '../js/import/waiting-song.ts'
import { getSongsElsewhere } from '../js/library/other-songs.ts'
import { isCcliNumber, songSelectLink } from '../js/library/songselect-link.ts'
import { rich } from '../js/rich-text.ts'
import { determineSetlistType } from '../js/setlist/new-setlist.ts'
import { LONGEST_SETLIST_NOTE, LONGEST_SONG_NOTE, setlistNote } from '../js/setlist/setlist-note.ts'
import { openDefaultSpace } from '../js/spaces/all-spaces.ts'
import { importTargetOf } from '../js/spaces/default-space.ts'
import { type JoinDevice, joinDevice } from '../js/spaces/join-device.ts'
import {
  type LeaderMatch,
  leaderName,
  NEW_PERSON,
  normalizeEmail,
  resolveLeader,
} from '../js/spaces/leaders.ts'
import {
  getSignedInUser,
  getSpacePeople,
  livePeople,
  newPerson,
  settleLeader,
} from '../js/spaces/people.ts'
import { isOneOfMine, listSpaces } from '../js/spaces/space.ts'
import { t } from '../js/text.ts'
import { toast } from '../js/toast.ts'
import { formatSetlistDate } from '../js/utils/date-utils.ts'
import { errorMessage, failedWith } from '../js/utils/errors.ts'
import type {
  SetlistDetails,
  SetlistDetailsForm,
  SetlistDetailsSaveEvent,
} from './setlist-details-form.ts'
import './setlist-details-form.ts'
import { renderImportTarget } from './import-target.ts'
import { buttonStyles } from './shared-styles.ts'

/** The setlist is made, and the page is about to go to url. Cancelable: preventDefault() stops the navigation (for tests) */
export class SetlistEmailImportedEvent extends Event {
  static readonly type = 'setlist-email-import:imported'
  readonly url: string
  constructor(url: string) {
    super(SetlistEmailImportedEvent.type, { bubbles: true, composed: true, cancelable: true })
    this.url = url
  }
}

/** The reviewed email is kept here, so a reload or a trip to SongSelect does not lose it */
const KEPT = 'chordless:email-import'

/** Set once the person has said they use this browser, not an installed app, for setlists from email */
const IN_BROWSER = 'chordless:email-import-in-browser'

/** How tall a song's note is: a line when there is none, and room to read most of a long one */
const rowsFor = (note: string): number =>
  Math.min(
    6,
    note.split('\n').reduce((rows, line) => rows + Math.max(1, Math.ceil(line.length / 26)), 0)
  )

/** What the person decided about a row, as kept */
interface Decisions {
  include: boolean
  pick: string
  key: string
  notes: string
  /** The version they chose, of those the library has: empty for the one the emailed chart is closest to */
  version?: string
}

const decisionsOf = ({ include, pick, key, notes, version }: Decisions): Decisions => ({
  include,
  pick,
  key,
  notes,
  version,
})

/** The rest of what they decided: of the setlist itself, and of the one it updates */
interface Place {
  details: SetlistDetails | null
  target: string
  useNote: boolean | null
  keepIds: string[]
}

/** What was kept of a review, for a reload or a trip to SongSelect */
interface Kept {
  /** The waiting setlist's id */
  id: string | null
  /** The space it goes into, if the person chose */
  spaceId?: string
  /** The note as the person left it */
  note?: string
  email: ImportedSetlist
  rows: Decisions[]
  unlisted: Decisions[]
  place?: Place
}

/** A song of the email, and what the person has decided about it */
interface Row {
  song: ImportedSong
  match: SongMatch
  include: boolean
  /** A candidate's uuid, or 'new' for a placeholder (for a song the library may have) */
  pick: string
  key: string
  notes: string
  version?: string
  /** The library's versions of the song, the closest to the emailed chart first: none where it had none, or the song is not the library's own */
  versions: ComparedVersion[]
}

/**
 * SetlistEmailImport Component
 *
 * Makes a setlist from a leader's email. The email is forwarded to the import address, and the
 * Worker keeps the songs it read from the text and the PDFs for the address it came from
 * (worker/src/email-imports.ts), with the chart of each as ChordPro: that is compared with the library's, and is imported only if the
 * person says so, in the steps any song is (import-steps.ts), which come back here. At /import-setlist the page lists
 * the ones waiting for the signed-in account, and opens the only one at once; /import-setlist/<id>
 * is one of them. In a browser whose installed app keeps data of its own (an iPhone's Home Screen,
 * Safari's Dock), where the reply's link opens, it first says the setlist is waiting in the app.
 * Each song is matched to the library. One it lacks has to be imported
 * first, from SongSelect with the bookmarklet: it gets a link to the song's page (or a search for
 * its title, if the email gave no clear CCLI number), and the page looks again when the person
 * comes back. The setlist can't be made until every song in it is in the library, so a song can
 * be left out instead. The date, leader and the rest are checked in the setlist form.
 *
 * Events:
 * @fires SetlistEmailImportedEvent - url, where the page is about to go. Cancelable.
 */
export class SetlistEmailImport extends LitElement {
  static override properties = {
    route: { attribute: false },
    _state: { state: true }, // 'choose' | 'pick' | 'reading' | 'review' | 'saving'
    _waiting: { state: true },
    _signedIn: { state: true },
    _error: { state: true },
    _email: { state: true },
    _rows: { state: true },
    _unlisted: { state: true },
    _setlist: { state: true },
    _people: { state: true },
    _sameDate: { state: true },
    _target: { state: true },
    _keepIds: { state: true },
    _note: { state: true },
    _useNote: { state: true },
    _spaces: { state: true },
    _spaceId: { state: true },
  }

  declare route: Route | undefined
  declare _state: 'choose' | 'pick' | 'reading' | 'review' | 'saving'
  /** The spaces the setlist can go into, and the one it goes into ('' until it is worked out: the default) */
  declare _spaces: Space[]
  declare _spaceId: string
  /**
   * Whether the setlist goes to a church's team, whose leaders are its worship leaders' accounts: then nobody is made or
   * changed on this device, and a leader who is not one is named in words (`leaderName`), which the team syncs as it is
   */
  _inChurch = false
  /** The setlists from email waiting for the account, once looked for */
  declare _waiting: WaitingImport[]
  /** The address signed in, '' if nobody is */
  declare _signedIn: string
  declare _error: string
  declare _email: ImportedSetlist | null
  declare _rows: Row[]
  declare _unlisted: Row[]
  declare _setlist: Partial<Setlist>
  declare _people: Person[]
  declare _sameDate: Setlist[]
  /** 'new', or the id of the setlist of that date the email updates */
  declare _target: string
  /** Songs only the setlist has that the person keeps in an update */
  declare _keepIds: Set<string>
  /** The note for the setlist: what the email said beside its songs, as the person has it */
  declare _note: string
  /** Whether an update gives the setlist this note; null until they say, when only a setlist with none of its own is given it */
  declare _useNote: boolean | null

  /** The device, and whether this is the installed app itself (a test gives its own) */
  device: JoinDevice = joinDevice()
  standalone: boolean = window.matchMedia('(display-mode: standalone)').matches
  /** The Worker's setlists from email (a test gives its own) */
  imports: Pick<typeof emailImports, 'list' | 'get' | 'charts' | 'remove' | 'leader'> = emailImports
  /** Where an emailed chart is put to be imported (a test gives its own) */
  songs: Pick<typeof songImports, 'add'> = songImports
  signedInUser: () => Promise<{ email: string } | null> = getSignedInUser
  go: (url: string, options?: GoOptions) => Promise<unknown> = goTo

  /** The id of the waiting setlist shown */
  _shownId: string | null = null
  _db: ChordlessDB | null = null
  /** The people there were when the email was opened, and who its leader is among them */
  _stored: Person[] = []
  /** The person that would be made of the email's leader, made once for this email (a new person has an id of its own) */
  _newLeader: Person | null = null
  _who: { name: string; email: string } = { name: '', email: '' }
  _match: LeaderMatch = { kind: 'none' }
  /** People the email's leader needs that are not stored yet: saved with the setlist, if they lead it */
  _pendingPeople: Person[] = []
  _library: LibrarySong[] = []
  /** The charts that came with the email, by the name of the file each was */
  _charts: ReadonlyMap<string, string> = new Map()
  /** A leader who was typed in before the page was left, and is no person yet */
  _typedLeader = ''
  /** The songs of the other databases, which a setlist may use (copied in when it is made) */
  _elsewhere: SongWithContent[] = []
  _lyrics: LyricsCache = new Map()
  _onReturn = () => {
    if (document.visibilityState === 'visible') void this._refresh()
  }

  static override styles = [
    buttonStyles,
    css`
    :host {
      display: block;
      flex: 1;
      min-height: 0;
      overflow-y: auto;
      color: var(--text-color);
    }
    .page { max-width: 700px; margin: 0 auto; padding: 2rem 1rem; }
    h2 { margin: 0 0 1rem; font-size: calc(var(--font-ui) * 1.3); }
    h3 { margin: 1.5rem 0 0.75rem; font-size: calc(var(--font-ui) * 1.1); }
    .status { color: var(--text-secondary, #5f6b6d); }
    .status.error { color: var(--color-danger, #e74c3c); }
    /* Something to check: the warning colour, tinted, over the page's own (so in either theme) */
    .notice {
      background: color-mix(in srgb, var(--color-warning, #f39c12) 14%, transparent);
      color: var(--text-color);
      border: 2px solid var(--color-warning, #f39c12);
      border-radius: 8px;
      padding: 0.75rem 1rem;
      margin: 0 0 1rem;
      min-width: 0;
    }
    .songs ~ .notice { margin-top: 1rem; }
    .notice a { color: inherit; text-decoration-thickness: 2px; text-decoration-color: var(--color-warning, #f39c12); }
    .notice label { display: block; margin: 0.35rem 0; }
    /* (a fieldset's legend sits on its border unless it floats: inside the box, as the other notices' words are) */
    fieldset.notice legend { float: left; width: 100%; padding: 0; margin: 0 0 0.25rem; font-weight: 600; }
    fieldset.notice legend + * { clear: both; }
    input[type='radio'], input[type='checkbox'] { accent-color: var(--button-bg, #2477ad); }
    /* The page's own fields, as the setlist form's below */
    select,
    input[type='text'] {
      box-sizing: border-box;
      max-width: 100%;
      padding: 0.4rem 0.6rem;
      border: 2px solid var(--border-light, #e0e0e0);
      border-radius: 6px;
      font: inherit;
      background-color: var(--bg-tertiary, white);
      color: var(--text-color);
    }
    select:focus,
    input[type='text']:focus {
      outline: none;
      border-color: var(--button-bg, #2477ad);
    }
    .leader-match select { display: block; margin-top: 0.5rem; width: 100%; }
    .changes ul { margin: 0 0 0.75rem; padding-left: 1.25rem; }
    .changes li { margin: 0.25rem 0; }
    .changes .hint { color: var(--text-secondary, #5f6b6d); font-size: var(--font-ui-small); }
    ol.songs, ul.songs { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 0.75rem; }
    .song {
      display: grid;
      grid-template-columns: auto 1fr;
      gap: 0.25rem 0.75rem;
      padding: 0.75rem;
      border: 2px solid var(--border-light, #ecf0f1);
      border-radius: 10px;
    }
    .song > input[type='checkbox'] { align-self: start; margin-top: 0.4rem; }
    .song.off { opacity: 0.55; }
    .song .title { font-weight: 600; }
    .song .listed { color: var(--text-secondary, #5f6b6d); font-size: 0.85em; }
    .song .fields { display: flex; gap: 0.75rem; flex-wrap: wrap; margin-top: 0.25rem; }
    .song .key { width: 4.5rem; }
    .song .note { flex: 1; min-width: 10rem; }
    .match.ok { color: var(--color-success, #27ae60); }
    .match.none { color: var(--text-secondary, #5f6b6d); }
    .chart { margin: 0.25rem 0; font-size: 0.9em; overflow-wrap: anywhere; }
    .chart label { display: flex; flex-wrap: wrap; align-items: center; gap: 0.5rem; margin-bottom: 0.25rem; }
    .chart select { flex: 1 1 8rem; min-width: 0; }
    .song > div { min-width: 0; }
    .candidates { display: flex; flex-direction: column; gap: 0.15rem; margin: 0.25rem 0; }
    .hint { color: var(--text-secondary, #5f6b6d); font-size: 0.9em; }
    .waiting { list-style: none; margin: 0 0 1rem; padding: 0; display: flex; flex-direction: column; gap: 0.5rem; }
    .waiting a {
      display: block;
      padding: 0.75rem;
      border: 2px solid var(--border-light, #ecf0f1);
      border-radius: 10px;
      color: inherit;
      text-decoration: none;
    }
    .waiting a:hover, .waiting a:focus-visible { border-color: var(--button-bg, #2477ad); }
    .actions { display: flex; gap: 0.75rem; flex-wrap: wrap; margin: 1rem 0; }
    .space-picker { display: flex; align-items: center; gap: 0.5rem; flex-wrap: wrap; margin: 0 0 1rem; font-weight: 600; }
    .space-picker select { flex: 1; min-width: 12rem; font-weight: normal; }
    button.small {
      padding: 0.1rem 0.6rem;
      border: 1px solid var(--border-light, #ccc);
      border-radius: 4px;
      background: transparent;
      color: inherit;
      font: inherit;
      font-size: 0.85em;
      cursor: pointer;
    }
    .setlist-note h3 { margin-bottom: 0.5rem; }
    textarea {
      display: block;
      box-sizing: border-box;
      width: 100%;
      padding: 0.4rem 0.6rem;
      border: 2px solid var(--border-light, #e0e0e0);
      border-radius: 6px;
      font: inherit;
      line-height: 1.4;
      resize: vertical;
      background-color: var(--bg-tertiary, white);
      color: var(--text-color);
    }
    textarea:focus { outline: none; border-color: var(--button-bg, #2477ad); }
    .setlist-note .hint { margin: 0.35rem 0; }
    .setlist-note label { overflow-wrap: anywhere; }
    .create { display: flex; gap: 0.75rem; justify-content: flex-end; margin-top: 1.5rem; }
    `,
  ]

  constructor() {
    super()
    this._state = 'pick'
    this._waiting = []
    this._signedIn = ''
    this._spaces = []
    this._spaceId = ''
    this._error = ''
    this._email = null
    this._rows = []
    this._unlisted = []
    this._setlist = {}
    this._people = []
    this._sameDate = []
    this._target = 'new'
    this._keepIds = new Set()
    this._note = ''
    this._useNote = null
  }

  override connectedCallback(): void {
    super.connectedCallback()
    document.addEventListener('visibilitychange', this._onReturn)
    window.addEventListener('focus', this._onReturn)
    void this._restore()
  }

  override disconnectedCallback(): void {
    document.removeEventListener('visibilitychange', this._onReturn)
    window.removeEventListener('focus', this._onReturn)
    super.disconnectedCallback()
  }

  /** A change of route within the page: another waiting setlist, or back to the list of them */
  override willUpdate(changed: Map<string, unknown>): void {
    if (!changed.has('route') || changed.get('route') === undefined) return
    const id = this._routeId()
    if (id && id !== this._shownId) void this._openHeld(id)
    else if (!id && this._shownId) {
      this._shownId = null
      this._email = null
      void this._lookForWaiting(false)
    }
  }

  _routeId(): string | null {
    return this.route?.name === 'import-setlist' && 'importId' in this.route
      ? this.route.importId
      : null
  }

  /** What opens first: the waiting setlist in the address, or the list */
  async _restore(): Promise<void> {
    const id = this._routeId()
    if (id) return this._openHeld(id)
    // (an installed app that keeps its own data is not where Mail opens a link: the setlist waits there too)
    if (this.device.separateApp && !this.standalone && !this._inBrowserChosen()) {
      this._state = 'choose'
      return
    }
    await this._lookForWaiting()
  }

  /** What was kept of a review, if it was of the same waiting setlist */
  _readKept(id: string): Kept | null {
    try {
      const kept = JSON.parse(sessionStorage.getItem(KEPT) ?? 'null') as Kept | null
      return kept?.email && kept.id === id ? kept : null
    } catch {
      // (what was kept cannot be read: it is no use to anyone)
      this._forget()
      return null
    }
  }

  /** One of the setlists waiting, with what the person decided about it before a reload, if they did */
  async _openHeld(id: string): Promise<void> {
    this._state = 'reading'
    this._shownId = id
    this._error = ''
    try {
      const email = await this.imports.get(id)
      this._charts = await this._chartsOf(id)
      const kept = this._readKept(id)
      this._spaceId = kept?.spaceId ?? ''
      await this._review(email, kept?.rows, kept?.unlisted, kept?.note, kept?.place)
    } catch (error) {
      console.error('[EmailImport] Could not open a setlist from email:', error)
      this._shownId = null
      this._email = null
      this._forget()
      this._error =
        error instanceof TeamError && error.status === 404
          ? t('email-import-gone')
          : failedWith(
              error,
              t('email-import-list-failed', { reason: errorMessage(error) }),
              t('email-import-list-failed-plain')
            )
      await this._lookForWaiting(false)
    }
  }

  /** The charts of a waiting setlist: it can be made without them */
  async _chartsOf(id: string): Promise<ReadonlyMap<string, string>> {
    try {
      return await this.imports.charts(id)
    } catch (error) {
      console.warn('[EmailImport] Could not read the charts of a setlist from email:', error)
      return new Map()
    }
  }

  /** The setlists waiting for the account; the only one is opened at once, unless `openOnly` is false */
  async _lookForWaiting(openOnly = true): Promise<void> {
    this._state = 'reading'
    const user = await this.signedInUser()
    this._signedIn = user?.email ?? ''
    this._waiting = []
    if (user) {
      try {
        this._waiting = await this.imports.list()
      } catch (error) {
        console.error('[EmailImport] Could not look for setlists from email:', error)
        this._error = failedWith(
          error,
          t('email-import-list-failed', { reason: errorMessage(error) }),
          t('email-import-list-failed-plain')
        )
      }
    }
    const [only] = this._waiting
    if (openOnly && only && this._waiting.length === 1) {
      await this.go(`/import-setlist/${encodeURIComponent(only.id)}`, { replace: true })
      return
    }
    this._state = 'pick'
  }

  _inBrowserChosen(): boolean {
    try {
      return localStorage.getItem(IN_BROWSER) === '1'
    } catch {
      return false
    }
  }

  /** The person uses this browser for it: the setlists are looked for here, and it is not asked again */
  _carryOn = (): void => {
    try {
      localStorage.setItem(IN_BROWSER, '1')
    } catch {
      // (asked again next time)
    }
    void this._lookForWaiting()
  }

  /** Not wanted: it no longer waits */
  _dismiss = async (): Promise<void> => {
    const id = this._shownId
    if (!id) return
    try {
      await this.imports.remove(id)
    } catch (error) {
      console.error('[EmailImport] Could not dismiss a setlist from email:', error)
      this._error = failedWith(
        error,
        t('email-import-list-failed', { reason: errorMessage(error) }),
        t('email-import-list-failed-plain')
      )
      return
    }
    waitingImports.gone(id)
    this._forget()
    await this.go('/import-setlist')
  }

  _keep(): void {
    if (!this._email) return
    try {
      sessionStorage.setItem(
        KEPT,
        JSON.stringify({
          id: this._shownId,
          spaceId: this._spaceId,
          note: this._note,
          email: this._email,
          rows: this._rows.map(decisionsOf),
          unlisted: this._unlisted.map(decisionsOf),
          place: {
            details: this._details(),
            target: this._target,
            useNote: this._useNote,
            keepIds: [...this._keepIds],
          },
        } satisfies Kept)
      )
    } catch {
      // Storage may be full or off: the review just won't survive a reload
    }
  }

  _form(): SetlistDetailsForm | null | undefined {
    return this.shadowRoot?.querySelector('setlist-details-form')
  }

  /** The setlist's details as the form has them, with a leader who is no person yet as NEW_PERSON: they are made again when it is opened again */
  _details(): SetlistDetails | null {
    const form = this._form()
    if (!form) return null
    const { details } = form
    return details.leaderId === this._newLeader?.id
      ? { ...details, leaderId: NEW_PERSON }
      : this._leaderTyped(details)
  }

  /** A leader typed in before the page was left is shown by name when it is come back to, and is still a person to find or make */
  _leaderTyped(details: SetlistDetails): SetlistDetails {
    const { leaderName, ...rest } = details
    return leaderName && leaderName === this._typedLeader
      ? { ...rest, newLeader: leaderName }
      : details
  }

  /** Put back what was decided of the setlist, where it still stands */
  _putBack({ details, target, useNote, keepIds }: Place): void {
    if (details) {
      const { leaderId, newLeader = '', ...rest } = details
      if (
        leaderId === NEW_PERSON ? this._newLeader : this._stored.some(({ id }) => id === leaderId)
      )
        this._chooseLeader(leaderId)
      else if (!leaderId) this._chooseLeader('')
      this._typedLeader = newLeader
      this._setlist = { ...this._setlist, ...rest, ...(newLeader ? { leaderName: newLeader } : {}) }
    }
    if (this._sameDate.some(({ id }) => id === target) || target === 'new') this._target = target
    this._useNote = useNote
    this._keepIds = new Set(keepIds)
  }

  _forget(): void {
    try {
      sessionStorage.removeItem(KEPT)
    } catch {
      // nothing kept to forget
    }
  }

  /** Reset to the email: the setlist as it came, with nothing decided, in the default space */
  _startAgain(): void {
    this._forget()
    this._spaceId = ''
    if (this._shownId) void this._openHeld(this._shownId)
  }

  /**
   * The database of the space the setlist goes into: the one chosen, or the default space (the first that can be
   * written to: importTargetOf), as for a song imported
   */
  async _openTarget(): Promise<ChordlessDB> {
    this._spaces = (await listSpaces()).filter(isOneOfMine)
    if (!this._spaces.some(space => space.id === this._spaceId))
      this._spaceId = importTargetOf(this._spaces)?.id ?? ''
    /* v8 ignore next -- a device with no space at all: the tests always have some */
    if (!this._spaceId) return openDefaultSpace()
    return openSpace(this._spaceId)
  }

  /**
   * Make it in another space: the songs are matched in that space's library (or copied in from another, as
   * anywhere), and its people looked through for the leader. What was decided of each song is kept.
   */
  async _chooseSpace(spaceId: string): Promise<void> {
    if (spaceId === this._spaceId || !this._email) return
    this._spaceId = spaceId
    await this._review(
      this._email,
      this._rows.map(decisionsOf),
      this._unlisted.map(decisionsOf),
      this._note
    )
  }

  /**
   * What other spaces' songs are looked through for, as the space the setlist goes into: by its space id, not
   * its database's name, which is its library's once the device has moved into libraries. So a church team's
   * setlist uses only its church's songs (other-songs.ts), never another church's or the person's own.
   */
  _elsewhereOf(db: ChordlessDB): string {
    /* v8 ignore next -- a device with no space at all opens the default, by name: the tests always have some */
    return this._spaceId || db.dbName
  }

  /** Show an email for review, with what the person had decided about it, if they had */
  async _review(
    email: ImportedSetlist,
    rows?: Decisions[],
    unlisted?: Decisions[],
    note = email.note ?? '',
    place?: Place
  ): Promise<void> {
    const db = await this._openTarget()
    this._db = db
    this._elsewhere = await getSongsElsewhere(this._elsewhereOf(db))
    this._library = await libraryForMatching(db, this._lyrics, this._elsewhere)
    this._email = email
    this._note = note
    this._useNote = null
    const make = (songs: ImportedSong[], include: boolean, kept?: Decisions[]) =>
      songs.map((song, i) => {
        const row = this._rowFor(song, include)
        const was = kept?.[i]
        if (was) Object.assign(row, was, { pick: this._pickFor(row.match, was.pick) })
        return row
      })
    this._rows = make(email.songs, true, rows)
    this._unlisted = make(email.unlisted, false, unlisted)
    await this._compareAll()
    this._inChurch = Boolean(this._spaces.find(space => space.id === this._spaceId)?.team?.churchId)
    const spacePeople = await getSpacePeople(db)
    // (a church team's setlist may be led only by one of its worship leaders, or by a name)
    const people = this._inChurch
      ? spacePeople.people.filter(person => person.leaderEligible !== false)
      : spacePeople.people
    const me = people.find(person => person.id === spacePeople.me?.id)
    this._stored = people
    this._who = { name: email.leader.name.trim(), email: normalizeEmail(email.leader.email) }
    this._newLeader = newPerson(this._who)
    this._match = (await this._leaderByAddress(people)) ?? resolveLeader(people, this._who)
    const date = email.date || nearestSunday()
    this._setlist = {
      date,
      time: '10:30',
      // (no name: the email's subject says which email it was, not what the setlist is called, and a Sunday's
      // setlist needs none; so the type is the day's, a Church Service on a Sunday)
      type: determineSetlistType(date),
      name: '',
    }
    // A leader the email names who is known is used; one it might mean is suggested, to be
    // confirmed; one nobody knows is a new person; an email with none is led by you
    const first =
      this._match.kind === 'match'
        ? this._match.person.id
        : this._match.kind === 'suggest'
          ? this._match.candidates[0].id
          : this._newLeader
            ? NEW_PERSON
            : (me?.id ?? '')
    this._chooseLeader(first)
    this._sameDate = (await db.getAllSetlists()).filter(have => have.date === date)
    this._keepIds = new Set()
    // The same leader's setlist for that day is most likely the one this email is about
    const mine = this._sameDate.filter(have => have.leaderId === this._setlist.leaderId)
    this._target = mine.length === 1 ? mine[0].id : 'new'
    this._typedLeader = ''
    if (place) this._putBack(place)
    this._state = 'review'
    // (what the form says is kept too, once it is drawn with what was put back)
    await this.updateComplete
    await this._form()?.updateComplete
    this._keep()
  }

  /**
   * For a church's team, the worship leader the email's leader is, by their address, which only the Worker can tell (a device
   * has nobody's address but its own): for a setlist waiting on the Worker, whose email had an address. Null otherwise, or when
   * the Worker cannot be asked (offline): then they are found by name, as anywhere.
   */
  async _leaderByAddress(people: Person[]): Promise<LeaderMatch | null> {
    if (!this._inChurch || !this._shownId || !this._who.email) return null
    try {
      const id = await this.imports.leader(this._shownId, this._spaceId)
      const person = people.find(each => each.id === id)
      return person ? { kind: 'match', person, by: 'email' } : null
    } catch (error) {
      console.warn('[EmailImport] Could not ask who leads it, so it is by name:', error)
      return null
    }
  }

  /**
   * Choose who leads the setlist: a person's id, NEW_PERSON for one made from the email's leader,
   * or '' for none. The email's address is added to the person chosen, if they have not got it, when
   * the setlist is made; a new person is stored then too.
   */
  _chooseLeader(choice: string): void {
    let pending: Person[] = []
    let leaderId = choice
    if (choice === NEW_PERSON) {
      // (for a church's team, only to show the name: it is not stored, and the setlist names them in words)
      const made = this._newLeader as Person
      leaderId = made.id
      pending = [made]
    } else if (!this._inChurch) {
      const chosen = this._stored.find(each => each.id === choice)
      if (chosen && this._who.email && !chosen.emails.includes(this._who.email)) {
        pending = [
          {
            ...chosen,
            emails: [...chosen.emails, this._who.email],
            modifiedDate: new Date().toISOString(),
          },
        ]
      }
    }
    this._pendingPeople = pending
    this._people = livePeople([
      ...this._stored.filter(person => !pending.some(each => each.id === person.id)),
      ...pending,
    ])
    this._setlist = { ...this._setlist, leaderId }
  }

  /** The setlist being updated, if the person chose that */
  _updating(): Setlist | undefined {
    return this._sameDate.find(have => have.id === this._target)
  }

  /** The note an update gives the setlist, if it does */
  _noteFor(existing: Setlist): string | undefined {
    const note = this._note.trim()
    return note && (this._useNote ?? !setlistNote(existing)) ? note : undefined
  }

  /** The songs to go in the setlist, as the person has settled them (those in the library) */
  _chosen(): ReviewedSong[] {
    return [...this._rows, ...this._unlisted]
      .filter(row => row.include && !this._needsImport(row))
      .map(row => this._reviewed(row))
  }

  /** Look at the library again, as songs may have been imported from SongSelect meanwhile */
  async _refresh(): Promise<void> {
    if (this._state !== 'review' || !this._db) return
    try {
      this._elsewhere = await getSongsElsewhere(this._elsewhereOf(this._db))
      this._library = await libraryForMatching(this._db, this._lyrics, this._elsewhere)
    } catch (error) {
      console.warn('[EmailImport] Could not look at the library again:', error)
      return
    }
    for (const row of [...this._rows, ...this._unlisted]) {
      const was = row.match.kind
      row.match = this._matchOf(row.song)
      row.pick = this._pickFor(row.match, was === 'possible' ? row.pick : undefined)
    }
    await this._compareAll()
    this._rows = [...this._rows]
    this._unlisted = [...this._unlisted]
    this._keep()
  }

  /** The library's song: as an email's songs are matched, or else the one that has the words of the emailed chart, to be confirmed */
  _matchOf(song: ImportedSong): SongMatch {
    const match = matchLibrary(song, this._library)
    if (match.kind === 'ccli' || match.kind === 'title') return match
    const chart = this._chartOf(song)
    const found = chart && songOfWords(chart, this._library)
    if (!found) return match
    const others = match.kind === 'possible' ? match.candidates : []
    return { kind: 'possible', candidates: [found, ...others.filter(each => each !== found)] }
  }

  /** The chart the email had for a song */
  _chartOf(song: ImportedSong): string | undefined {
    return song.chartFilename ? this._charts.get(song.chartFilename) : undefined
  }

  async _compareAll(): Promise<void> {
    await Promise.all([...this._rows, ...this._unlisted].map(row => this._compare(row)))
  }

  /** Compare the emailed chart with the library's versions of the song */
  async _compare(row: Row): Promise<void> {
    const song = this._songOf(row)
    const chart = this._chartOf(row.song)
    const versions =
      song && chart && !song.source
        ? await versionsLike(this._db as ChordlessDB, song.id, chart)
        : []
    // (another may have been picked meanwhile)
    if (this._songOf(row) === song) row.versions = versions
  }

  /** The version to go in the setlist: the one the person chose, or the closest to the emailed chart */
  _versionOf(row: Row): ComparedVersion | undefined {
    return row.versions.find(({ song }) => song.uuid === row.version) ?? row.versions[0]
  }

  /** Which candidate is picked: the person's choice if it still stands, else the best */
  _pickFor(match: SongMatch, wanted?: string): string {
    if (match.kind !== 'possible') return 'new'
    if (wanted === 'new' || match.candidates.some(c => c.uuid === wanted)) return wanted as string
    // A song found by a line of its words is the person's to confirm: nothing is picked for them
    return match.via === 'lyrics' ? 'new' : match.candidates[0].uuid
  }

  _rowFor(song: ImportedSong, include: boolean): Row {
    const match = this._matchOf(song)
    return {
      song,
      match,
      include,
      pick: this._pickFor(match),
      key: song.key ?? '',
      notes: song.notes,
      versions: [],
    }
  }

  _change(row: Row, changes: Partial<Row>): void {
    Object.assign(row, changes)
    if ('pick' in changes) void this._compare(row).then(() => this.requestUpdate())
    this.requestUpdate()
    this._keep()
  }

  /** Does the song have to be imported from SongSelect before it can be in the setlist? */
  _needsImport(row: Row): boolean {
    return row.match.kind === 'none' || (row.match.kind === 'possible' && row.pick === 'new')
  }

  /** The songs to import first: wanted in the setlist, and not in the library */
  _missing(): Row[] {
    return [...this._rows, ...this._unlisted].filter(row => row.include && this._needsImport(row))
  }

  /** What the person has settled on for a row that is in the library */
  _reviewed(row: Row): ReviewedSong {
    const found = this._songOf(row)
    if (!found) throw new Error(`${row.song.title} is not in the library`)
    const uuid = this._versionOf(row)?.song.uuid
    const library = uuid ? { ...found, uuid } : found
    return { song: row.song, key: row.key.trim() || null, notes: row.notes.trim(), library }
  }

  /** The library's song that a row is, as it is matched or picked: null for one it lacks */
  _songOf({ match, pick }: Row): LibrarySong | null {
    if (match.kind === 'ccli' || match.kind === 'title') return match.song
    if (match.kind !== 'possible' || pick === 'new') return null
    return match.candidates.find(c => c.uuid === pick) ?? match.candidates[0]
  }

  /**
   * Take the emailed chart of a song through the steps of importing one, which come back here: the song is then in the library, or has another version.
   * One that needs its lead sheet first waits on the list with the others
   */
  async _importChart(row: Row): Promise<void> {
    const { song } = row
    this._keep()
    try {
      const taken = await this.songs.add({
        part: 'chart',
        content: this._chartOf(song) as string,
        name: song.chartFilename as string,
      })
      const steps = new URLSearchParams({ email: this._shownId as string, in: this._spaceId })
      const waits = needOf(taken) && !this._songOf(row)
      await this.go(waits ? '/import-song' : `/import-song/${taken.id}?${steps}`)
    } catch (error) {
      console.error('[EmailImport] Could not import an emailed chart:', error)
      toast(t('toast-email-chart-failed', { title: song.title }), {
        kind: 'error',
        details: errorMessage(error),
        action: { label: t('action-try-again'), run: () => void this._importChart(row) },
      })
    }
  }

  async _create(event: SetlistDetailsSaveEvent): Promise<void> {
    event.stopPropagation()
    await this._save(event.details)
  }

  /** Make the setlist, or change the one of that date, as the person chose */
  async _save(details?: SetlistDetailsSaveEvent['details']): Promise<void> {
    if (!this._db) return
    if (this._missing().length) return
    this._state = 'saving'
    try {
      const chosen = this._chosen()
      const reviewed = await copyFromElsewhere(this._db, chosen, this._elsewhere)
      const existing = this._updating()
      let setlist: Setlist
      if (existing) {
        setlist = await updateImportedSetlist(
          this._db,
          existing,
          reviewed,
          this._keepIds,
          this._noteFor(existing)
        )
      } else {
        const fields = await settleLeader(this._db, {
          ...(details ? this._leaderTyped(details) : this._setlist),
          leaderId: (details ?? this._setlist).leaderId ?? '',
        })
        const byName = this._inChurch && fields.leaderId === this._newLeader?.id
        if (!this._inChurch) {
          await this._db.savePeople(this._pendingPeople.filter(each => each.id === fields.leaderId))
        }
        setlist = await createImportedSetlist(
          this._db,
          {
            ...fields,
            ...(byName ? { leaderId: '', leaderName: this._newLeader?.name } : {}),
            note: this._note,
            createdBy: (await getSignedInUser())?.email,
          },
          reviewed
        )
      }
      this._forget()
      if (this._shownId) {
        // Made: it no longer waits (if this fails, it is there to dismiss, and goes in a week)
        const id = this._shownId
        await this.imports.remove(id).then(
          () => waitingImports.gone(id),
          error => {
            console.warn('[EmailImport] Could not remove the setlist from email:', error)
          }
        )
      }
      const url = `/setlist/${setlist.id}`
      if (this.dispatchEvent(new SetlistEmailImportedEvent(url))) void goTo(url)
    } catch (error) {
      console.error('[EmailImport] Could not create the setlist:', error)
      this._error = failedWith(
        error,
        t('email-import-create-failed', { reason: errorMessage(error) }),
        t('email-import-create-failed-plain')
      )
      this._state = 'review'
    }
  }

  override render() {
    const page =
      this._state === 'review' || this._state === 'saving'
        ? this._renderReview()
        : this._state === 'choose'
          ? this._renderChoose()
          : this._renderPick()
    return html`<div class="page">${page}</div>`
  }

  /** In a browser whose installed app keeps its own data: the setlist is waiting in the app */
  _renderChoose() {
    return html`
      <h2>${t('email-import-heading')}</h2>
      <p>${t('email-import-choose')}</p>
      <div class="actions">
        <button class="btn" @click=${this._carryOn}>${t('email-import-here')}</button>
      </div>
    `
  }

  _renderPick() {
    const reading = this._state === 'reading'
    return html`
      <h2>${t('email-import-heading')}</h2>
      ${this._error ? html`<p class="status error" role="alert">❌ ${this._error}</p>` : nothing}
      ${reading ? html`<p class="status" role="status">${t('email-import-reading')}</p>` : this._renderWaiting()}
      <p>
        ${rich('email-import-text', { address: IMPORT_ADDRESS }, { mail: words => html`<a href="mailto:${IMPORT_ADDRESS}">${words}</a>` })}
      </p>
      <p>${t('email-import-privacy')}</p>
    `
  }

  /** The setlists waiting for the account, or why there are none to show */
  _renderWaiting() {
    if (!this._signedIn)
      return html`<p class="notice" role="note">${t('email-import-signed-out')}</p>`
    if (!this._waiting.length)
      return html`<p class="status">${t('email-import-none-waiting', { email: this._signedIn })}</p>`
    return html`
      <h3>${t('email-import-waiting')}</h3>
      <ul class="waiting" aria-label=${t('email-import-waiting')}>
        ${this._waiting.map(
          each =>
            html`<li><a href="/import-setlist/${encodeURIComponent(each.id)}">${t(
              'email-import-waiting-item',
              {
                name: each.name || t('email-import-untitled'),
                received: formatSetlistDate(each.receivedAt.slice(0, 10), 'short'),
                count: each.songs,
              }
            )}</a></li>`
        )}
      </ul>
    `
  }

  _renderReview() {
    const email = this._email as ImportedSetlist
    const missing = this._missing()
    const included = [...this._rows, ...this._unlisted].filter(row => row.include).length
    const updating = this._updating()
    return html`
      <h2>${email.name || t('email-import-untitled')}</h2>
      <div class="actions">
        <button class="btn" @click=${this._startAgain}>${t('email-import-reset')}</button>
        ${this._shownId ? html`<button class="btn" @click=${this._dismiss}>${t('email-import-dismiss')}</button>` : nothing}
      </div>
      ${renderImportTarget({
        spaces: this._spaces,
        value: this._spaceId,
        disabled: this._state === 'saving',
        choose: spaceId => this._chooseSpace(spaceId),
      })}
      ${this._error ? html`<p class="status error" role="alert">❌ ${this._error}</p>` : nothing}
      ${email.dateWarning ? html`<p class="notice" role="note">${t('email-import-date-warning', { warning: email.dateWarning })}</p>` : nothing}
      ${email.date ? nothing : html`<p class="notice" role="note">${t('email-import-no-date')}</p>`}
      ${this._sameDate.length ? this._renderSameDate() : nothing}
      <div ?hidden=${Boolean(updating)}>
        <h3>${t('email-import-setlist')}</h3>
        ${this._renderLeaderMatch()}
        <setlist-details-form
          .setlist=${this._setlist}
          .people=${this._people}
          .allowOtherLeader=${!this._inChurch}
          hide-actions
          auto-type
          @setlist-details-form:save=${this._create}
        ></setlist-details-form>
      </div>
      ${this._renderNote(updating)}
      <h3>${t('email-import-songs')}</h3>
      <p class="hint">${t('email-import-songs-hint')}</p>
      ${email.orderFromList ? nothing : html`<p class="notice" role="note">${t('email-import-no-list')}</p>`}
      <ol class="songs" aria-label=${t('email-import-songs')}>${this._rows.map((row, i) => this._renderRow(row, i + 1))}</ol>
      ${this._unlisted.length ? this._renderUnlisted() : nothing}
      ${
        missing.length
          ? html`<p class="notice" role="status">
            ${rich(missing.length === 1 ? 'email-import-missing-one' : 'email-import-missing-many', { count: missing.length }, { bookmarklet: words => html`<a href="/import-song" target="_blank" rel="noopener">${words}</a>` })}
          </p>`
          : nothing
      }
      ${updating && !missing.length ? this._renderChanges(updating) : nothing}
      <div class="create">
        <button class="btn" @click=${() => goTo('/import-song')}>${t('action-cancel')}</button>
        <button
          class="btn primary"
          ?disabled=${missing.length > 0 || included === 0 || this._state === 'saving'}
          @click=${() => (updating ? this._save() : this.shadowRoot?.querySelector('setlist-details-form')?.submit())}
        >${this._state === 'saving' ? t('email-import-saving') : updating ? t('email-import-update') : t('email-import-create')}</button>
      </div>
    `
  }

  /**
   * What the email said of its leader, when that is not settled by their address: who they are
   * among the people, or that they are new. Choosing changes the leader below and what is stored.
   */
  _renderLeaderMatch() {
    const { name, email } = this._who
    const match = this._match
    if ((!name && !email) || (match.kind === 'match' && match.by === 'email')) return nothing
    const label = name || email
    const isNew = this._newLeader?.id
    const chosen = this._setlist.leaderId === isNew ? NEW_PERSON : this._setlist.leaderId
    const learns =
      email && chosen !== NEW_PERSON && !this._inChurch
        ? html` ${t('email-import-learns', { email })}`
        : nothing
    return html`
      <div class="notice leader-match" role="group" aria-label=${t('email-import-who-leads')}>
        <label for="leader-match">
          ${
            match.kind === 'match'
              ? rich(
                  'email-import-leader-match',
                  { label, person: match.person.name },
                  { strong: words => html`<strong>${words}</strong>` }
                )
              : match.kind === 'suggest'
                ? t('email-import-leader-suggest', { label })
                : this._inChurch
                  ? t('email-import-leader-not-member', { label })
                  : t('email-import-leader-new', { label })
          }${learns}
        </label>
        <select
          id="leader-match"
          @change=${(event: Event) => this._chooseLeader((event.target as HTMLSelectElement).value)}
        >
          <option value=${NEW_PERSON} ?selected=${chosen === NEW_PERSON}>${t(this._inChurch ? 'email-import-name-only' : 'email-import-new-person', { label })}</option>
          ${this._stored.map(each => html`<option value=${each.id} ?selected=${chosen === each.id}>${each.name}</option>`)}
        </select>
      </div>
    `
  }

  /** What the email said beside its songs, to trim: the note of the setlist it makes, or of the one it updates if that is wanted */
  _renderNote(updating: Setlist | undefined) {
    const has = updating ? setlistNote(updating) : ''
    return html`
      <div class="setlist-note">
        <h3><label for="setlist-note">${t('email-import-setlist-note')}</label></h3>
        <textarea
          id="setlist-note"
          rows="4"
          maxlength=${LONGEST_SETLIST_NOTE}
          aria-describedby="setlist-note-hint"
          .value=${live(this._note)}
          @input=${(event: Event) => {
            this._note = (event.target as HTMLTextAreaElement).value
            this._keep()
          }}
        ></textarea>
        <p class="hint" id="setlist-note-hint">${t('email-import-setlist-note-hint')}</p>
        ${
          updating && this._note.trim()
            ? html`<label>
                <input
                  type="checkbox"
                  id="use-note"
                  .checked=${live(this._noteFor(updating) !== undefined)}
                  @change=${(event: Event) => {
                    this._useNote = (event.target as HTMLInputElement).checked
                  }}
                />
                ${has ? t('email-import-replace-note', { note: has }) : t('email-import-give-note')}
              </label>`
            : nothing
        }
      </div>
    `
  }

  _renderSameDate() {
    return html`
      <fieldset class="notice" role="group" aria-label=${t('email-import-same-date-label')}>
        <legend>
          ${t(this._sameDate.length === 1 ? 'email-import-same-date-one' : 'email-import-same-date-many', { date: formatSetlistDate(this._sameDate[0].date) })}
        </legend>
        ${this._sameDate.map(
          have =>
            html`<label>
              <input type="radio" name="target" .checked=${this._target === have.id} @change=${() => this._chooseTarget(have.id)} />
              ${rich('email-import-update-target', { setlist: have.name || have.type }, { setlist: words => html`<a href="/setlist/${have.id}" target="_blank" rel="noopener">${words}</a>` })}${leaderName(this._people, have.leaderId, have.leaderName) ? html` (${leaderName(this._people, have.leaderId, have.leaderName)})` : nothing}
            </label>`
        )}
        <label>
          <input type="radio" name="target" .checked=${this._target === 'new'} @change=${() => this._chooseTarget('new')} />
          ${t('email-import-new-setlist')}
        </label>
      </fieldset>
    `
  }

  _chooseTarget(target: string): void {
    this._target = target
    this._keepIds = new Set()
    this._useNote = null
  }

  /** What updating would change in the setlist, for the person to look over */
  _renderChanges(setlist: Setlist) {
    const titles = new Map(this._library.map(song => [song.id, song.title]))
    const changes = changesTo(
      setlist,
      this._chosen(),
      id => titles.get(id) ?? t('email-import-a-song')
    )
    return html`
      <section class="changes" aria-label=${t('email-import-changes-label')}>
        <h3>${setlist.name ? t('email-import-changes', { setlist: setlist.name }) : t('email-import-changes-unnamed')}</h3>
        ${
          hasChanges(changes)
            ? html`<ul>
              ${changes.added.map(title => html`<li>${t('email-import-adds', { title })}</li>`)}
              ${changes.removed.map(
                ({ songId, title }) => html`<li>
                  <label>
                    <input type="checkbox" .checked=${this._keepIds.has(songId)} @change=${(e: Event) => this._keepSong(songId, (e.target as HTMLInputElement).checked)} />
                    ${t('email-import-keep', { title })}
                  </label>
                </li>`
              )}
              ${changes.keys.map(({ title, from, to }) => html`<li>${t('email-import-key-change', { title, from: from ?? t('email-import-no-key'), to })}</li>`)}
              ${changes.reordered ? html`<li>${t('email-import-reordered')}</li>` : nothing}
            </ul>`
            : this._noteFor(setlist)
              ? nothing
              : html`<p>${t('email-import-nothing')}</p>`
        }
        <p class="hint">${t('email-import-left-as-is')}</p>
      </section>
    `
  }

  _keepSong(id: string, keep: boolean): void {
    const ids = new Set(this._keepIds)
    if (keep) ids.add(id)
    else ids.delete(id)
    this._keepIds = ids
  }

  _renderRow(row: Row, number: number) {
    const { song } = row
    return html`
      <li class="song ${row.include ? '' : 'off'}">
        <input
          type="checkbox"
          aria-label=${t('email-import-include', { title: song.title })}
          .checked=${row.include}
          @change=${(e: Event) => this._change(row, { include: (e.target as HTMLInputElement).checked })}
        />
        <div>
          <span class="title">${number}. ${song.title}</span>
          ${song.listed && song.listed !== song.title ? html`<div class="listed">${t('email-import-listed-as', { listed: song.listed })}</div>` : nothing}
          ${song.pairedBy ? html`<div class="listed">${t('email-import-paired', { title: song.title })}</div>` : nothing}
          ${this._renderMatch(row)}
          <div class="fields">
            <label>${t('email-import-key')}
              <input type="text" class="key" .value=${row.key} @input=${(e: Event) => this._change(row, { key: (e.target as HTMLInputElement).value })} />
            </label>
            <label class="note">${t('email-import-note')}
              <textarea
                rows=${rowsFor(row.notes)}
                maxlength=${LONGEST_SONG_NOTE}
                .value=${live(row.notes)}
                @input=${(e: Event) => this._change(row, { notes: (e.target as HTMLTextAreaElement).value })}
              ></textarea>
            </label>
          </div>
        </div>
      </li>
    `
  }

  _renderMatch(row: Row) {
    const { match, song } = row
    if (match.kind === 'ccli' || match.kind === 'title') {
      const there = match.song.source
      return html`<div class="match ok">${there ? t('email-import-in-space', { space: there.label }) : t('email-import-in-library')}${match.song.title === song.title ? '' : html`: ${match.song.title}`}</div>${this._renderChart(row)}`
    }
    if (match.kind === 'possible') {
      const name = `pick-${song.title}-${song.ccli ?? ''}`
      return html`
        <div class="match">${t(match.via === 'lyrics' ? 'email-import-by-lyrics' : 'email-import-is-it')}</div>
        <div class="candidates" role="radiogroup" aria-label=${t('email-import-which', { title: song.title })}>
          ${match.candidates.map(
            candidate =>
              html`<label><input type="radio" name=${name} .checked=${row.pick === candidate.uuid} @change=${() => this._change(row, { pick: candidate.uuid })} /> ${candidate.title}</label>`
          )}
          <label><input type="radio" name=${name} .checked=${row.pick === 'new'} @change=${() => this._change(row, { pick: 'new' })} /> ${t('email-import-none-of-these')}</label>
        </div>
        ${row.pick === 'new' ? this._renderImport(row) : this._renderChart(row)}
      `
    }
    return this._renderImport(row)
  }

  /** The emailed chart beside the library's: which version it is closest to, how it differs, and importing it as one */
  _renderChart(row: Row) {
    const version = this._versionOf(row)
    if (!version || !row.include) return nothing
    const { song, differences } = version
    // (a song the setlist has already keeps the version it has)
    const keeps = this._updating()?.songs.some(({ songId }) => songId === song.id)
    return html`
      <div class="chart">
        ${
          row.versions.length > 1 && !keeps
            ? html`<label>${t('email-import-version')}
                <select class="version" @change=${(e: Event) => this._change(row, { version: (e.target as HTMLSelectElement).value })}>
                  ${row.versions.map(({ song: { uuid }, name }) => html`<option value=${uuid} ?selected=${uuid === song.uuid}>${name}</option>`)}
                </select>
              </label>`
            : nothing
        }
        ${isDifferent(differences) ? t('email-import-chart-differs', { said: sayDifferences(differences, 3) }) : t('email-import-chart-same')}
        ${isAnotherArrangement(differences) ? t('email-import-chart-another') : nothing}
        ${isDifferent(differences) ? this._renderImportChart(row, t('email-import-chart-version')) : nothing}
      </div>
    `
  }

  _renderImportChart(row: Row, action: string) {
    return html`<button
      class="small import-chart"
      aria-label=${t('email-import-chart-of', { action, title: row.song.title })}
      @click=${() => this._importChart(row)}
    >${action}</button>`
  }

  /** For a song that has to be imported: where to get it, the chart that came with the email, or leaving it out */
  _renderImport(row: Row) {
    if (!row.include) return html`<div class="match none">${t('email-import-not-in-library')}</div>`
    const { song } = row
    return html`
      <div class="match none">
        ${t('email-import-not-in-library')}
        <a href=${songSelectLink(song)} target="_blank" rel="noopener">${t(isCcliNumber(song.ccli) ? 'email-import-open' : 'email-import-search')}</a>
        ${this._chartOf(song) ? this._renderImportChart(row, t('email-import-chart-import')) : nothing}
        <button class="small" @click=${() => this._change(row, { include: false })}>${t('email-import-leave-out')}</button>
      </div>
    `
  }

  _renderUnlisted() {
    return html`
      <h3>${t('email-import-unlisted')}</h3>
      <ul class="songs" aria-label=${t('email-import-unlisted-label')}>
        ${this._unlisted.map(
          row => html`
            <li class="song">
              <input type="checkbox" aria-label=${t('email-import-add', { title: row.song.title })} .checked=${row.include}
                @change=${(e: Event) => this._change(row, { include: (e.target as HTMLInputElement).checked })} />
              <div>
                <span class="title">${row.song.title}</span>
                ${this._renderMatch(row)}
              </div>
            </li>
          `
        )}
      </ul>
    `
  }
}
customElements.define('setlist-email-import', SetlistEmailImport)

declare global {
  interface HTMLElementTagNameMap {
    'setlist-email-import': SetlistEmailImport
  }
  interface GlobalEventHandlersEventMap {
    [SetlistEmailImportedEvent.type]: SetlistEmailImportedEvent
  }
}
