/**
 * The chords a person has changed on a song's lead sheet and not saved (docs/CHART_EDITOR.md, "Changing chords"): the song is shown with them
 * in every form, and they are kept until the tab is closed, so that no way of leaving the song loses them.
 */
import type { ChordlessDB } from './db.ts'
import {
  type EditChoices,
  isEditedSheet,
  type SavedEdit,
  saveChords,
  sheetToEdit,
} from './edited-chart.ts'
import { ChordProParser } from './parser.ts'
import { chordKey } from './section-bars.ts'
import {
  type ChordAt,
  type ChordChange,
  type ChordPlace,
  chordId,
  type ShownChords,
  type TracedChart,
} from './sheet-chords.ts'

const draftKey = (uuid: string) => `chord-draft:${uuid}`

interface Draft {
  /** The chart they were made on: on another, they are no use */
  before: string
  log: ChordChange[]
}

function draftOf(uuid: string, before: string): ChordChange[] {
  const kept = sessionStorage.getItem(draftKey(uuid))
  const draft = kept ? (JSON.parse(kept) as Draft) : null
  return draft?.before === before ? draft.log : []
}

export class ChordSession {
  readonly uuid: string
  /** What the variant is called now */
  readonly label: string
  /** Saving changes this variant: it was made this way */
  readonly inPlace: boolean
  readonly isDefault: boolean
  readonly db: ChordlessDB
  /** The key the sheet is written in */
  readonly key: string
  /** The changes as they were made: the last of a chord is what it is now */
  #log: ChordChange[]
  #traced: TracedChart
  #before: string
  #sections: { label: string; chords: number }[]
  #shown: ShownChords | null = null

  /** Start on a variant of a library: null for one whose chords cannot be changed on a lead sheet */
  static async open(db: ChordlessDB, uuid: string): Promise<ChordSession | null> {
    const song = await db.getSong(uuid)
    const traced = song && (await sheetToEdit(db, song))
    if (!traced) return null
    return new ChordSession(db, traced, {
      uuid,
      label: song.variantLabel,
      inPlace: isEditedSheet(song),
      isDefault: song.isDefault,
    })
  }

  constructor(
    db: ChordlessDB,
    traced: TracedChart,
    song: { uuid: string; label: string; inPlace: boolean; isDefault: boolean }
  ) {
    this.db = db
    this.uuid = song.uuid
    this.label = song.label
    this.inPlace = song.inPlace
    this.isDefault = song.isDefault
    this.#traced = traced
    this.#before = traced.change([]).text
    const { metadata, sections } = new ChordProParser().parse(this.#before)
    this.key = metadata.key as string
    this.#sections = sections.map(({ label, lines }) => ({
      // (a chart made from a sheet names every section)
      label: label as string,
      chords: lines.flatMap(line => line.segments.filter(({ chord }) => chord)).length,
    }))
    this.#log = draftOf(this.uuid, this.#before)
  }

  /** The chords that are not as the sheet has them */
  get changes(): ChordChange[] {
    const last = new Map(this.#log.map(change => [chordId(change), change]))
    return [...last.values()].filter(change => change.to !== this.#traced.textAt(change))
  }

  /** The song with the changes in it: the same object until there is another change */
  get shown(): ShownChords {
    this.#shown ??= this.#show()
    return this.#shown
  }

  #show(): ShownChords {
    const { changes } = this
    const { text, score, chords, bars } = this.#traced.change(changes)
    const changed = new Set(changes.map(chordId))
    const placeOf = (at: ChordAt): ChordPlace => ({ at, changed: changed.has(chordId(at)) })
    return {
      text,
      score,
      inText: chords.map(placeOf),
      inBar: (bar, nth) => {
        const drawn = score.measures[bar]?.chords.flatMap((chord, i) =>
          chordKey(chord.text) === null ? [] : [bars[bar]?.[i]]
        )
        const at = drawn?.[nth]
        return at && placeOf(at)
      },
    }
  }

  /** The sections a chord of the sheet is sung in, each time it is */
  sungIn(at: ChordAt): string[] {
    const id = chordId(at)
    let n = 0
    return this.#sections.flatMap(({ label, chords }) => {
      const own = this.#traced.chords.slice(n, n + chords)
      n += chords
      return own.some(each => chordId(each) === id) ? [label] : []
    })
  }

  #keep(log: ChordChange[]): void {
    this.#log = log
    this.#shown = null
    try {
      if (log.length) {
        const draft: Draft = { before: this.#before, log }
        sessionStorage.setItem(draftKey(this.uuid), JSON.stringify(draft))
      } else sessionStorage.removeItem(draftKey(this.uuid))
    } catch (error) {
      // (no room for them: they are still here, until the page is left)
      console.warn('[ChordSession] Could not keep the changed chords:', error)
    }
  }

  /** Put a chord in the place of one of the sheet's, in the sheet's own key; null takes it out */
  set(at: ChordAt, to: string | null): void {
    this.#keep([...this.#log, { ...at, to }])
  }

  /** Take back the last change */
  undo(): void {
    this.#keep(this.#log.slice(0, -1))
  }

  /** Give up every change. Gives what puts them back */
  clear(): () => void {
    const log = this.#log
    this.#keep([])
    return () => this.#keep(log)
  }

  save(choices: EditChoices): Promise<SavedEdit> {
    return saveChords(this.db, this.uuid, this.changes, choices)
  }
}
