/** What is done once an edit of a song is saved, however it was edited (docs/CHART_EDITOR.md): the page is told, and the person, with one Undo */
import type { ChordlessDB } from '../db.ts'
import { t } from '../text.ts'
import { toast } from '../toast.ts'
import { errorMessage } from '../utils/errors.ts'
import type { SavedEdit } from './edited-chart.ts'

/** A chart was edited, or an edit undone: this is the version to show now */
export class ChartEditedEvent extends Event {
  static readonly type = 'chart-editor:edited'
  readonly uuid: string
  /** The version whose chart was edited; none where an edit was undone */
  readonly from: string | null
  /** Whoever hears it can do something more, such as have a setlist play it: what came of that is said with the saving, and undone with it */
  also: Promise<{ said: string; undo?: () => Promise<void> } | null> | null = null
  constructor(uuid: string, from: string | null = null) {
    super(ChartEditedEvent.type, { bubbles: true, composed: true })
    this.uuid = uuid
    this.from = from
  }
}

/** Say that an edit is saved, at once; and then what more came of it, with one Undo for both. `host` is what the page hears it from */
export function tellEdited(
  host: EventTarget,
  saved: SavedEdit,
  {
    from,
    label,
    defaultIn,
    said = t('toast-chart-saved', { version: label }),
  }: {
    /** The version it was made from; null where what plays that is to go on doing so */
    from: string | null
    label: string
    /** The library, where the edit was made the song's default: setlists go on playing what they name */
    defaultIn: ChordlessDB | null
    /** What is said of it, where that is not that it is saved as a version */
    said?: string
  }
): void {
  const event = new ChartEditedEvent(saved.song.uuid, from)
  host.dispatchEvent(event)
  void say(host, saved, said, event.also, defaultIn)
}

async function say(
  host: EventTarget,
  saved: SavedEdit,
  said: string,
  also: ChartEditedEvent['also'],
  defaultIn: ChordlessDB | null
): Promise<void> {
  let undone = false
  const undo = (more?: () => Promise<void>) => ({
    action: {
      label: t('action-undo'),
      run: () => {
        undone = true
        void undoEdit(host, saved, more)
      },
    },
  })
  toast(said, undo())
  try {
    const more = await also
    // (undone while the setlist was being changed: that goes back too)
    if (undone) {
      await more?.undo?.()
      return
    }
    const { playingAnother, setlistsOnAnother } = await import('./setlist-versions.ts')
    const others = defaultIn && (await setlistsOnAnother(defaultIn, saved.song.id))
    const count = others ? playingAnother(others, saved.song).length : 0
    const words = [more?.said, count ? t('chart-edit-other-setlists', { count }) : null]
    if (!undone && words.some(Boolean))
      toast([said, ...words].filter(Boolean).join(' '), undo(more?.undo))
  } catch (error) {
    console.error('[ChartEdited] The setlist could not play the edited chart:', error)
    toast(t('toast-setlist-version-failed'), { kind: 'error', details: errorMessage(error) })
  }
}

async function undoEdit(
  host: EventTarget,
  saved: SavedEdit,
  more?: () => Promise<void>
): Promise<void> {
  try {
    // (the setlist first: it is not to play a version that has gone)
    await more?.()
    host.dispatchEvent(new ChartEditedEvent(await saved.undo()))
  } catch (error) {
    console.error('[ChartEdited] Could not undo the edit:', error)
    toast(t('toast-chart-undo-failed'), { kind: 'error', details: errorMessage(error) })
  }
}

declare global {
  interface GlobalEventHandlersEventMap {
    [ChartEditedEvent.type]: ChartEditedEvent
  }
}
