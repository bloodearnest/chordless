/**
 * The setlist's own details, for its info dialog: what it is and who leads it, to read or to change, and moving or deleting it; and the leader's
 * note on the whole of it. (What may be changed, and by whom, is access-controller.ts.)
 */
import type { AppModal } from '../../components/app-modal.ts'
import { SetlistDetailsIdentifyEvent } from '../../components/setlist-details-form.ts'
import {
  SetlistInfoDeleteEvent,
  type SetlistInfoDialog,
  SetlistInfoMoveEvent,
  SetlistInfoSaveEvent,
} from '../../components/setlist-info-dialog.ts'
import type { SetlistNoteDialog } from '../../components/setlist-note-dialog.ts'
import { goTo } from '../app/navigation.ts'
import { buildUrl } from '../app/router.ts'
import type { Setlist, Space } from '../data-types.ts'
import { type ChordlessDB, openSpace, type RemovedSetlist } from '../db.ts'
import { getSpacePeople, identifyMe, settleLeader } from '../spaces/people.ts'
import { getSpaceById, listSpaces, onChordless } from '../spaces/space.ts'
import { spaceTitle } from '../spaces/space-label.ts'
import { transferSetlists } from '../spaces/space-transfer.ts'
import { t } from '../text.ts'
import { toast } from '../toast.ts'
import { setlistTitle } from '../utils/date-utils.ts'
import { errorMessage } from '../utils/errors.ts'
import type { AccessController } from './access-controller.ts'
import { clearSetlistLocalState } from './local-state.ts'
import { setlistNote } from './setlist-note.ts'

/** What the controller asks of the page it is in */
export interface DetailsHost {
  readonly root: HTMLElement
  readonly currentSetlist: Setlist | undefined
  /** A setlist received by link */
  readonly _readOnly: boolean
  /** The page has been left */
  readonly _disposed: boolean
  readonly access: Pick<
    AccessController,
    'mayControl' | 'settle' | 'askForEveryone' | 'whoControls'
  >
  _database(): ChordlessDB
  _space(): Promise<Space>
  /** Change the setlist as it is stored: the setlist as it is then, or undefined if it is gone */
  editSetlist(change: (setlist: Setlist) => unknown): Promise<Setlist | undefined>
  /** The setlist's date, name or leader has changed: show it where the page says them */
  detailsChanged(): void
  /** The note has changed: show it above the songs */
  noteChanged(): void
}

export class DetailsController {
  #host: DetailsHost

  constructor(host: DetailsHost) {
    this.#host = host
  }

  #find<T extends HTMLElement>(selector: string): T | null {
    return this.#host.root.querySelector<T>(selector)
  }

  get #dialog(): SetlistInfoDialog | null {
    return this.#find<SetlistInfoDialog>('#setlist-info-dialog')
  }

  // ==================== The dialog ====================

  /** Hear what is chosen in the dialog, for as long as the page is open */
  listen(signal: AbortSignal): void {
    // (it is in the page's template)
    const dialog = this.#dialog as SetlistInfoDialog
    dialog.addEventListener(SetlistInfoSaveEvent.type, event => void this.save(event.changes), { signal }) // biome-ignore format: one line
    dialog.addEventListener(SetlistInfoDeleteEvent.type, () => void this.delete(), { signal })
    dialog.addEventListener(SetlistInfoMoveEvent.type, event => void this.move(event.spaceId), { signal }) // biome-ignore format: one line
    dialog.addEventListener(
      SetlistDetailsIdentifyEvent.type,
      async event => {
        await identifyMe(this.#host._database(), event.personId)
        await this.#givePeople(dialog)
      },
      { signal }
    )
  }

  async show(): Promise<void> {
    const { currentSetlist: setlist, access, _readOnly: received } = this.#host
    const dialog = this.#dialog
    if (!dialog || !setlist) return
    // (who leads it, or what role this person has, may have changed since the page was shown)
    await access.settle(setlist)
    dialog.readonly = received || !access.mayControl
    dialog.readonlyReason = !received && !access.mayControl ? await access.whoControls() : ''
    dialog.beforeEdit = () => access.askForEveryone()
    await this.#givePeople(dialog)
    dialog.moveTargets = dialog.readonly ? [] : await this.#moveTargets()
    await dialog.show(setlist)
  }

  /**
   * Give the dialog the people: to read, the people there are; to edit, those the space's
   * members and you would be as well, and who of them is you (or that the person should say)
   */
  async #givePeople(dialog: SetlistInfoDialog): Promise<void> {
    dialog.allowOtherLeader = !(await this.#host._space()).team?.churchId
    if (dialog.readonly) {
      dialog.people = await this.#host._database().getAllPeople()
      dialog.meId = null
      dialog.askWho = false
      return
    }
    const { people, me, askWho } = await getSpacePeople(this.#host._database())
    dialog.people = people
    dialog.meId = me?.id ?? null
    dialog.askWho = askWho
  }

  /** The other spaces on this device it could be moved to: none from a church's team, or to one, as their songs are in the church's library */
  async #moveTargets(): Promise<{ id: string; name: string }[]> {
    const space = await this.#host._space()
    if (space.team?.churchId) return []
    return (await listSpaces())
      .filter(({ id, team }) => id !== space.id && team?.role !== 'reader' && !team?.churchId)
      .map(other => ({ id: other.id, name: spaceTitle(other) }))
  }

  // ==================== Changing it ====================

  /**
   * Save edited details (date, time, type, name, leader) from the dialog. On failure the dialog stays in edit mode with
   * what was typed.
   */
  async save(changes: SetlistInfoSaveEvent['changes']): Promise<void> {
    if (!this.#host.currentSetlist) return
    let setlist: Setlist | undefined
    try {
      const {
        leaderId,
        leaderName: named,
        ...fields
      } = await settleLeader(this.#host._database(), changes)
      setlist = await this.#host.editSetlist(stored => {
        Object.assign(stored, fields)
        // (a person, a name in words, or no leader: never both of the first two, or the server refuses the setlist)
        delete stored.leaderId
        delete stored.leaderName
        if (leaderId) stored.leaderId = leaderId
        else if (named) stored.leaderName = named
      })
    } catch (error) {
      console.error('[SetlistInfo] Failed to save setlist details:', error)
      toast(t('toast-setlist-details-failed'), { kind: 'error', details: errorMessage(error) })
      return
    }
    // (the setlist is gone)
    if (!setlist) return
    this.#host.detailsChanged()
    const dialog = this.#dialog as SetlistInfoDialog
    // (a leader typed in with "Other…" is a person made by this save)
    await this.#givePeople(dialog)
    await dialog.show(setlist)
  }

  /** The leader's note on the whole setlist, '' for none */
  get note(): string {
    const { currentSetlist } = this.#host
    return currentSetlist ? setlistNote(currentSetlist) : ''
  }

  /** Write the note, which everyone has: asked about first if the setlist is someone else's */
  async editNote(): Promise<void> {
    const { access } = this.#host
    if (!access.mayControl || !(await access.askForEveryone())) return
    const before = this.note
    const note = await this.#find<SetlistNoteDialog>('#setlist-note-dialog')?.edit(before)
    if (note === undefined || note === before || this.#host._disposed) return
    try {
      await this.#host.editSetlist(stored => {
        stored.note = note
      })
    } catch (error) {
      console.error('[SetlistNote] Failed to save the note:', error)
      toast(t('toast-setlist-note-failed'), { kind: 'error', details: errorMessage(error) })
      return
    }
    this.#host.noteChanged()
  }

  // ==================== Taking it away ====================

  /** Ask in one of the page's questions, with what it is about in words */
  async #ask(name: 'delete' | 'move', words: string): Promise<boolean> {
    const modal = this.#find<AppModal>(`#${name}-setlist-modal`)
    const text = modal?.querySelector(`#${name}-setlist-text`)
    if (text) text.textContent = words
    return Boolean(await modal?.ask())
  }

  /** Delete this setlist, after asking, and go home. A toast offers Undo for a while */
  async delete(): Promise<void> {
    const { currentSetlist: setlist } = this.#host
    if (!setlist) return
    const space = await this.#host._space()
    const words = onChordless(space)
      ? t('confirm-setlist-delete-shared', { space: spaceTitle(space) })
      : t('confirm-setlist-delete-local')
    if (!(await this.#ask('delete', words))) return
    const database = this.#host._database()
    const { spaceId } = database
    let removed: RemovedSetlist | undefined
    try {
      removed = await database.removeSetlist(setlist.id)
    } catch (error) {
      console.error('[SetlistInfo] Failed to delete the setlist:', error)
      toast(t('toast-setlist-delete-failed'), { kind: 'error', details: errorMessage(error) })
      return
    }
    // The section states and capos this device kept for it
    try {
      clearSetlistLocalState(setlist.id)
    } catch {
      // Storage may be unavailable; nothing else refers to it
    }
    this.#dialog?.close()
    await goTo(buildUrl({ name: 'home' }))
    if (removed) {
      const gone = removed
      toast(t('toast-setlist-deleted', { title: setlistTitle(setlist, 'short') }), {
        action: { label: t('action-undo'), run: () => void restoreSetlist(spaceId, gone) },
      })
    }
  }

  /**
   * Move this setlist to another space on this device, after asking: it is added there (with
   * the charts it uses, and its leader as a person of that space), then removed from this one
   * (the next sync removes it there). The other space sends it to its
   * own server when it next syncs.
   */
  async move(spaceId: string): Promise<void> {
    const { currentSetlist: setlist } = this.#host
    if (!setlist) return
    const [here, target] = await Promise.all([this.#host._space(), getSpaceById(spaceId)])
    if (!target || here.team?.churchId || target.team?.churchId) return
    const title = setlistTitle(setlist, 'short')
    const words = t('confirm-setlist-move-message', { title, from: here.name, to: target.name })
    if (!(await this.#ask('move', words))) return
    try {
      const destination = await openSpace(target.id)
      try {
        const database = this.#host._database()
        const report = await transferSetlists(database, destination, [setlist.id], 'move')
        if (report.setlistsAdded === 0) {
          toast(t('toast-setlist-move-exists', { title, space: target.name }))
          return
        }
      } finally {
        destination.db?.close()
      }
    } catch (error) {
      console.error('[SetlistInfo] Failed to move the setlist:', error)
      toast(t('toast-setlist-move-failed'), { kind: 'error', details: errorMessage(error) })
      return
    }
    this.#dialog?.close()
    await goTo(buildUrl({ name: 'home' }))
    toast(t('toast-setlist-moved', { title, space: target.name }))
  }
}

/** Undo a deletion: put the setlist back in the space it was deleted from */
async function restoreSetlist(spaceId: string, removed: RemovedSetlist): Promise<void> {
  try {
    const database = await openSpace(spaceId)
    try {
      await database.restoreSetlist(removed)
    } finally {
      database.db?.close()
    }
    toast(t('toast-setlist-restored', { title: setlistTitle(removed.setlist, 'short') }))
  } catch (error) {
    console.error('[SetlistInfo] Failed to bring the setlist back:', error)
    toast(t('toast-setlist-restore-failed'), { kind: 'error', details: errorMessage(error) })
  }
}
