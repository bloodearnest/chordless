import { Task } from '@lit/task'
import { html, nothing } from 'lit'
import { createRef, ref } from 'lit/directives/ref.js'
import { repeat } from 'lit/directives/repeat.js'
import { spaceTitle } from '../spaces/space-label.ts'
import { type SetlistSync, setlistSync, settlesIn } from '../sync/setlist-sync.ts'
import '../../components/app-header.ts'
import '../../components/song-sync-progress.ts'
import type { AppModal } from '../../components/app-modal.ts'
import '../../components/app-modal.ts'
import '../../components/icon.ts'
import type {
  SetlistDetailsForm,
  SetlistDetailsIdentifyEvent,
  SetlistDetailsSaveEvent,
} from '../../components/setlist-details-form.ts'
import '../../components/setlist-details-form.ts'
import type { HomeChip, HomeFilterEvent } from '../../components/home-filter.ts'
import type { SetlistGroup, SetlistRow } from '../../components/setlist-group.ts'
import '../../components/setlist-group.ts'
import '../../components/home-filter.ts'
import '../../components/status-message.ts'
import '../../components/welcome-card.ts'
import { goTo } from '../app/navigation.ts'
import type { Person, Setlist, Space } from '../data-types.ts'
import { watchData } from '../data-watcher.ts'
import { type ChordlessDB, openSpace } from '../db.ts'
import { CreateSetlistEvent } from '../setlist/create-setlist-event.ts'
import { createSetlist, determineSetlistType, getNextSunday } from '../setlist/new-setlist.ts'
import { listSharedWithMe } from '../share/share-receiver.ts'
import { openDefaultSpace, withSpace } from '../spaces/all-spaces.ts'
import { bySpaceAge, defaultSpaceOf, importTargetOf } from '../spaces/default-space.ts'
import { emptySpaceKind } from '../spaces/empty-space-kind.ts'
import { leaderName } from '../spaces/leaders.ts'
import { getSignedInUser, getSpacePeople, identifyMe, settleLeader } from '../spaces/people.ts'
import { ensureDefaultSpace, getSpaceById, isOneOfMine, listSpaces } from '../spaces/space.ts'
import { SHARED_COLOUR, teamColours } from '../spaces/team-colours.ts'
import { SyncStatusEvent } from '../sync/sync-status.ts'
import { t } from '../text.ts'
import { toast } from '../toast.ts'
import { setlistTitle, toLocalDateString } from '../utils/date-utils.ts'
import { errorMessage } from '../utils/errors.ts'
import { PageView, type ViewState } from './page-view.ts'

/** The place a setlist received by link is filed under, in the chips and on its tag (it is no team's) */
export const SHARED_ID = 'shared'

/** One group of setlists, for a <setlist-group>: the upcoming ones, or one month */
export interface SetlistMonth {
  /** `YYYY-MM`, `upcoming` or `unknown`: what is kept of the group between visits */
  key: string
  heading: string
  expanded: boolean
  setlists: SetlistRow[]
  current?: boolean
}

/** What the home page keeps of itself: which groups were changed, how many months were reached, the filter and the scroll */
interface HomeViewState extends ViewState {
  expanded?: Record<string, boolean>
  /** How many months of the past had been loaded (back to the page finds them as they were) */
  months?: number
  /** The chip that was chosen, if one was (back to the page finds it as it was; a reload starts at All) */
  filter?: string
}

/** The months of the past that are open and loaded at first: this one and the last */
const OPEN_MONTHS = 2
/** How many more months a scroll to the end of the list loads */
const MORE_MONTHS = 3

/** The places the home page has a chip for: the default first, then the others as they were made */
export function homeTabOrder(spaces: Space[], chosen?: string | null): Space[] {
  const first = defaultSpaceOf(spaces, chosen)
  return [...(first ? [first] : []), ...spaces.filter(space => space !== first).sort(bySpaceAge)]
}

/** `YYYY-MM` of a date, or none for one that is not a date */
const monthOf = (date: string): string | undefined => date.match(/^(\d{4}-\d{2})-\d{2}$/)?.[1]

/** `YYYY-MM` of the month before `month` */
function monthBefore(month: string): string {
  const [year, at] = month.split('-').map(Number)
  return at === 1 ? `${year - 1}-12` : `${year}-${String(at - 1).padStart(2, '0')}`
}

/** "March 2026" (the local language's) for `YYYY-MM` */
const monthHeading = (month: string): string =>
  new Date(Number(month.slice(0, 4)), Number(month.slice(5)) - 1, 1).toLocaleDateString(undefined, {
    month: 'long',
    year: 'numeric',
  })

/** A setlist as the home page lists it. `place` is the tag (a team's name), left out when there is only one place */
export function setlistRow(
  setlist: Setlist,
  people: Person[] = [],
  place?: { name: string; colour: string }
): SetlistRow {
  return {
    id: setlist.id,
    url: `/setlist/${setlist.id}`,
    displayName: setlistTitle(setlist, 'short'),
    leader: leaderName(people, setlist.leaderId, setlist.leaderName),
    type: setlist.type,
    date: setlist.date,
    songCount: Array.isArray(setlist.songs) ? setlist.songs.length : 0,
    ...(place ? { space: place.name, spaceColour: place.colour } : {}),
  }
}

/** A setlist received by link, as the home page lists it: it opens at its link */
export function sharedRow(setlist: Setlist, place?: { name: string; colour: string }): SetlistRow {
  return {
    ...setlistRow(setlist, [], place),
    url: `/s/${encodeURIComponent(setlist.received?.fileId ?? '')}`,
    leader: setlist.received?.leaderName?.trim() ?? '',
  }
}

/**
 * Every place's setlists as one list, newest first: today's and future ones first, then the past by month, newest first.
 * The last two months (this one and the one before) are open, the rest are not. A setlist with no usable date comes last.
 */
export function groupSetlistsByMonth(
  rows: SetlistRow[],
  today: string = toLocalDateString(new Date())
): SetlistMonth[] {
  const newestFirst = (a: SetlistRow, b: SetlistRow) => (b.date ?? '').localeCompare(a.date ?? '')
  const upcoming: SetlistRow[] = []
  const unknown: SetlistRow[] = []
  const byMonth = new Map<string, SetlistRow[]>()
  for (const row of rows) {
    const month = monthOf(row.date ?? '')
    if (!month) unknown.push(row)
    else if ((row.date as string) >= today) upcoming.push(row)
    else byMonth.set(month, [...(byMonth.get(month) ?? []), row])
  }
  const thisMonth = today.slice(0, 7)
  const open = new Set([thisMonth, monthBefore(thisMonth)])
  const months: SetlistMonth[] = [...byMonth.keys()]
    .sort()
    .reverse()
    .map(key => ({
      key,
      heading: monthHeading(key),
      expanded: open.has(key),
      setlists: (byMonth.get(key) as SetlistRow[]).sort(newestFirst),
    }))
  return [
    ...(upcoming.length
      ? [
          {
            key: 'upcoming',
            heading: t('home-current-upcoming'),
            expanded: true,
            current: true,
            setlists: upcoming.sort(newestFirst),
          },
        ]
      : []),
    ...months,
    ...(unknown.length
      ? [{ key: 'unknown', heading: t('home-month-unknown'), expanded: false, setlists: unknown }]
      : []),
  ]
}

/** The leader a new setlist starts with: the person using the app, if they are one of the space's people */
const leaderOf = (me: Person | null | undefined): string => me?.id || ''

/** The home page: the setlists, and a button to create one */
export class HomeView extends PageView {
  declare restoredState: HomeViewState | undefined

  #modal = createRef<AppModal>()
  #form = createRef<SetlistDetailsForm>()

  /** The Shared chip was chosen by the address (/?shared): the page shows what was shared with the user, in place of the teams' */
  get #sharedOnly(): boolean {
    return Boolean(this.route && 'shared' in this.route)
  }

  /** The chip chosen: a space's id, or `shared`; none is All (a reload starts at All, going back finds it as it was) */
  #chosen: string | undefined

  /** How many months of the past are loaded: a scroll to the end of the list loads more */
  #months = OPEN_MONTHS

  #more = new IntersectionObserver(entries => {
    if (entries.some(entry => entry.isIntersecting)) {
      this.#months += MORE_MONTHS
      this.requestUpdate()
    }
  })
  #end = createRef<HTMLElement>()

  #groups = new Task(this, {
    task: async (): Promise<{
      spaces: Space[]
      colours: Map<string, string>
      /** Every setlist of every place, with the space it is in (none for those received by link) */
      entries: { spaceId?: string; row: SetlistRow }[]
    }> => {
      const shared = await listSharedWithMe().catch(() => [])
      if (this.#sharedOnly) {
        return {
          spaces: [],
          colours: new Map(),
          entries: shared.map(setlist => ({ row: sharedRow(setlist) })),
        }
      }
      // Every space's setlists at once: no space is switched to (docs/SPACES.md)
      // (a device's first visit makes its Personal space, as opening the default one used to)
      await ensureDefaultSpace()
      const spaces = homeTabOrder((await listSpaces()).filter(isOneOfMine))
      const colours = teamColours(spaces)
      const entries: { spaceId?: string; row: SetlistRow }[] = (
        await Promise.all(
          spaces.map(async space => {
            const { setlists, people, unsent } = await withSpace(space.id, async db => ({
              setlists: await db.getAllSetlists(),
              people: await db.getAllPeople(),
              unsent: await db.getUnsentSetlists(),
            }))
            return setlists.map(setlist => ({
              spaceId: space.id,
              row: {
                ...setlistRow(setlist, people, {
                  name: spaceTitle(space),
                  colour: colours.get(space.id) as string,
                }),
                sync: this.#settled(setlistSync(unsent.get(setlist.id))),
              },
            }))
          })
        )
      ).flat()
      for (const setlist of shared) {
        entries.push({
          spaceId: undefined,
          row: sharedRow(setlist, { name: t('home-shared'), colour: SHARED_COLOUR }),
        })
      }
      return { spaces, colours, entries }
    },
    args: () => [],
  })

  #settling: ReturnType<typeof setTimeout> | undefined

  /** What there is to say of a setlist's changes: none of one that is about to go, which is looked at again when it should have */
  #settled(sync: SetlistSync | null): SetlistSync | null {
    const wait = settlesIn(sync)
    if (wait === 0) return sync
    clearTimeout(this.#settling)
    this.#settling = setTimeout(() => void this.#groups.run(), wait)
    return null
  }

  /** The chip chosen, or restored (a place that is gone from the device is All) */
  #filter(places: string[]): string {
    const wanted = this.#sharedOnly ? SHARED_ID : (this.#chosen ?? this.restoredState?.filter ?? '')
    return places.includes(wanted) ? wanted : ''
  }

  #choose(event: HomeFilterEvent): void {
    this.#chosen = event.id
    this.requestUpdate()
  }

  /** Setlists were saved or removed (by a sync, another tab, or the page itself): show the list as it is now (the old one stays until then) */
  constructor() {
    super()
    watchData(this, ['setlist'], () => {
      if (!this.#sharedOnly) void this.#groups.run()
    })
  }

  /** A space started or finished syncing: an empty one says which, and shows what came when it is done */
  #onSyncStatus = (event: SyncStatusEvent): void => {
    if (!this.#sharedOnly && event.spaceId) {
      void this.#groups.run()
    }
  }

  override connectedCallback(): void {
    super.connectedCallback()
    window.addEventListener(SyncStatusEvent.type, this.#onSyncStatus)
    this.addEventListener(CreateSetlistEvent.type, this.#onCreateSetlist)
  }

  /** An empty space's "Create a setlist": the same form as the + at the top */
  #onCreateSetlist = (): void => {
    void this.#openCreate()
  }

  override disconnectedCallback(): void {
    this.#more.disconnect()
    clearTimeout(this.#settling)
    window.removeEventListener(SyncStatusEvent.type, this.#onSyncStatus)
    this.removeEventListener(CreateSetlistEvent.type, this.#onCreateSetlist)
    super.disconnectedCallback()
  }

  /** The spaces a new setlist can go to (the ones that can be written to), when there is a choice */
  #targets: Space[] = []
  /** The one chosen in the create form; none is the default space (or the first that can be written to) */
  #targetId = ''

  /** The database a new setlist goes to */
  async #targetDB(): Promise<ChordlessDB> {
    const spaces = await listSpaces()
    const chosen = spaces.find(space => space.id === this.#targetId)
    return chosen ? openSpace(chosen.id) : openDefaultSpace()
  }

  /** The create form is opening: which spaces it can go to, starting at the default */
  async #loadTargets(): Promise<void> {
    const spaces = (await listSpaces()).filter(
      space => isOneOfMine(space) && !space.readOnly && space.team?.role !== 'reader'
    )
    this.#targets = spaces.length > 1 ? spaces : []
    // (a new setlist starts in the place chosen, if there is one, if it can be written to, else where an import goes)
    const inView = spaces.find(space => space.id === (this.#chosen ?? this.restoredState?.filter))
    this.#targetId = this.#targets.length ? ((inView ?? importTargetOf(spaces))?.id ?? '') : ''
    this.requestUpdate()
  }

  /** The person chose another space for the new setlist: its people are the ones to pick a leader from */
  async #chooseTarget(spaceId: string): Promise<void> {
    this.#targetId = spaceId
    const form = this.#form.value as SetlistDetailsForm
    const me = await this.#fillPeople(form)
    form.setlist = { ...form.setlist, leaderId: leaderOf(me) }
  }

  /** Give the form the people there are now, and who is using the app among them */
  async #fillPeople(form: SetlistDetailsForm) {
    const db = await this.#targetDB()
    const { people, me, askWho } = await getSpacePeople(db)
    const space = await getSpaceById(db.spaceId)
    form.allowOtherLeader = !space?.team?.churchId
    form.people = people
    form.meId = me?.id ?? null
    form.askWho = askWho
    return me
  }

  /** The person said which of the people they are: it is kept, and they become the default leader if none is chosen */
  async #identify(event: SetlistDetailsIdentifyEvent): Promise<void> {
    const form = this.#form.value as SetlistDetailsForm
    await identifyMe(await this.#targetDB(), event.personId)
    const me = await this.#fillPeople(form)
    if (me && !form.setlist.leaderId) form.setlist = { ...form.setlist, leaderId: me.id }
  }

  async #openCreate(): Promise<void> {
    const form = this.#form.value as SetlistDetailsForm
    await this.#loadTargets()
    const me = await this.#fillPeople(form)
    const date = toLocalDateString(getNextSunday())
    // Defaults: next Sunday, a Sunday morning service, led by you
    form.setlist = {
      date,
      time: '10:30',
      type: determineSetlistType(date, ''),
      name: '',
      leaderId: leaderOf(me),
    }
    this.#modal.value?.show()
  }

  async #create(event: SetlistDetailsSaveEvent): Promise<void> {
    try {
      const db = await this.#targetDB()
      const newSetlist = createSetlist({
        ...(await settleLeader(db, event.details)),
        createdBy: (await getSignedInUser())?.email,
      })
      // biome-ignore lint/plugin: a new setlist, with no stored one to write over
      await db.saveSetlist(newSetlist)
      this.#modal.value?.close()
      await goTo(`/setlist/${newSetlist.id}`)
    } catch (error) {
      console.error('Failed to create setlist:', error)
      toast(t('toast-setlist-create-failed'), {
        kind: 'error',
        details: errorMessage(error),
        action: { label: t('action-try-again'), run: () => this.#create(event) },
      })
    }
  }

  /** The groups changed from how they start (opened or closed), how many months are loaded, the chip chosen and the scroll */
  override captureViewState(): HomeViewState {
    const expanded: Record<string, boolean> = {}
    for (const group of this.querySelectorAll<SetlistGroup>('setlist-group'))
      expanded[group.dataset.key as string] = group.expanded
    const scroll = this.querySelector('main')?.scrollTop
    return {
      expanded,
      scroll,
      months: this.#months,
      filter: this.#chosen ?? this.restoredState?.filter,
    }
  }

  override willUpdate(changed: Map<PropertyKey, unknown>): void {
    super.willUpdate(changed)
    // (going back finds the months that were loaded, so the scroll has the list to land in)
    if (changed.has('restoredState') && this.restoredState?.months)
      this.#months = Math.max(this.#months, this.restoredState.months)
  }

  /** Watch the end of the list: when it comes into view, the months before are loaded (a new look at it, as it may still be in view) */
  override updated(changed: Map<PropertyKey, unknown>): void {
    super.updated(changed)
    this.#more.disconnect()
    if (this.#end.value) this.#more.observe(this.#end.value)
  }

  /**
   * The setlists of every place, newest first, with a tag for the place of each; the chips narrow them to one. For someone
   * with none of their own, the shared ones are all there is: they are the list, in place of the welcome card, if there are any.
   */
  #renderGroups({
    spaces,
    colours,
    entries,
  }: {
    spaces: Space[]
    colours: Map<string, string>
    entries: { spaceId?: string; row: SetlistRow }[]
  }) {
    const hasShared = entries.some(entry => !entry.spaceId)
    const chips: HomeChip[] = spaces.map(space => ({
      id: space.id,
      label: spaceTitle(space),
      colour: colours.get(space.id) as string,
    }))
    if (hasShared && spaces.length)
      chips.push({ id: SHARED_ID, label: t('home-shared'), colour: SHARED_COLOUR })
    const filter = this.#filter(chips.map(chip => chip.id))
    const strip = html`<home-filter
      .chips=${chips}
      .selected=${filter}
      @home-filter:select=${(event: HomeFilterEvent) => this.#choose(event)}
    ></home-filter>`
    // (one place has nothing to tell apart: no tags)
    const shown = entries
      .filter(
        entry => !filter || (filter === SHARED_ID ? !entry.spaceId : entry.spaceId === filter)
      )
      .map(entry => (chips.length < 2 ? { ...entry.row, space: undefined } : entry.row))
    const progress = html`<song-sync-progress restore></song-sync-progress>`
    if (shown.length === 0) {
      // A team's, or one being fetched, says what it is; an empty Personal space has the welcome card
      const space =
        spaces.find(each => each.id === filter) ?? (spaces.length === 1 ? spaces[0] : undefined)
      const kind = space && emptySpaceKind(space)
      if (space && (space.team || kind === 'syncing' || kind === 'not-synced')) {
        void import('../../components/empty-space.ts')
        return html`${strip}
          ${kind === 'syncing' ? nothing : progress}
          <empty-space .space=${space}></empty-space>`
      }
      return html`${strip}${progress}<welcome-card></welcome-card>`
    }
    const groups = groupSetlistsByMonth(shown)
    const upcoming = groups.filter(group => group.current)
    const months = groups.filter(group => !group.current && group.key !== 'unknown')
    const unknown = groups.filter(group => group.key === 'unknown')
    const loaded = months.slice(0, this.#months)
    const atEnd = loaded.length === months.length
    const renderGroups = (items: SetlistMonth[]) =>
      repeat(
        items,
        group => group.key,
        group => html`<setlist-group
          data-key=${group.key}
          .heading=${group.heading}
          .setlists=${group.setlists}
          .expanded=${this.restoredState?.expanded?.[group.key] ?? group.expanded}
        ></setlist-group>`
      )
    return html`
      ${strip}
      ${progress}
      ${renderGroups(upcoming)}
      ${renderGroups(loaded)}
      ${renderGroups(atEnd ? unknown : [])}
      ${atEnd ? nothing : html`<p class="more" ${ref(this.#end)}>${t('home-more-loading')}</p>`}
    `
  }

  // The first Lit update starts the task. Wait for the next render with its rows,
  // welcome card or error message before the shell begins background work.
  async initialContent(): Promise<void> {
    await this.updateComplete
    await this.#groups.taskComplete.catch(() => undefined)
    await this.updateComplete
  }

  override render() {
    return html`
      <app-header id="home-app-header" heading=${t('menu-setlists')}>
        <button
              slot="actions"
              class="create-setlist-button"
              id="create-setlist-button"
              aria-label=${t('home-create')}
              @click=${() => this.#openCreate()}
            >
              <app-icon name="add" size="24"></app-icon>
            </button>
      </app-header>

      <main class="home-content">
        <div id="setlist-list" class="setlist-list">
          ${this.#groups.render({
            pending: () =>
              this.#groups.value
                ? this.#renderGroups(this.#groups.value)
                : html`<status-message state="loading" message=${t('status-setlists-loading')}></status-message>`,
            complete: groups => this.#renderGroups(groups),
            error: error => {
              console.error('Error loading setlists:', error)
              return html`<status-message
                state="error"
                message=${t('status-setlists-failed')}
              ></status-message>`
            },
          })}
        </div>
      </main>

      <app-modal id="create-setlist-modal" heading=${t('setlist-create-heading')} ${ref(this.#modal)}>
        ${
          this.#targets.length
            ? html`<label class="create-space">
                ${t('home-create-into')}
                <select
                  id="create-setlist-space"
                  .value=${this.#targetId}
                  @change=${(event: Event) => this.#chooseTarget((event.target as HTMLSelectElement).value)}
                >
                  ${this.#targets.map(
                    space =>
                      html`<option value=${space.id} ?selected=${space.id === this.#targetId}>
                        ${space.team ? t('import-space-team', { space: space.name }) : spaceTitle(space)}
                      </option>`
                  )}
                </select>
              </label>`
            : ''
        }
        <setlist-details-form
          id="create-setlist-form"
          submit-label=${t('home-create-submit')}
          auto-type
          ${ref(this.#form)}
          @setlist-details-form:identify=${this.#identify}
          @setlist-details-form:save=${this.#create}
          @setlist-details-form:cancel=${() => this.#modal.value?.close()}
        ></setlist-details-form>
      </app-modal>
    `
  }
}
customElements.define('home-view', HomeView)

declare global {
  interface HTMLElementTagNameMap {
    'home-view': HomeView
  }
}
