/**
 * The chords and words a person has changed on a song's lead sheet and not saved (docs/CHART_EDITOR.md, "Changing chords"): the song is shown with them
 * in every form, and they are kept until the tab is closed, so that no way of leaving the song loses them.
 */
import type { ChartSection } from './data-types.ts'
import type { ChordlessDB } from './db.ts'
import {
  type EditChoices,
  isEditedSheet,
  type SavedEdit,
  saveOnSheet,
  sheetToEdit,
} from './edited-chart.ts'
import { ChordProParser } from './parser.ts'
import { chordKey } from './section-bars.ts'
import {
  type ChordAt,
  type ChordChange,
  type ChordPlace,
  chordId,
  type SheetChanges,
  type ShownChords,
  type TracedChart,
} from './sheet-chords.ts'
import { type LineWord, type WordChange, wordId, wordsOfLine } from './sheet-words.ts'

type Change = ChordChange | WordChange
const isWord = (change: Change): change is WordChange => 'word' in change
const isOfChord = (change: Change): change is ChordChange => !isWord(change)
const idOf = (change: Change) => (isWord(change) ? wordId(change.word) : chordId(change))
const NONE: SheetChanges = { chords: [], words: [] }

const draftKey = (uuid: string) => `chord-draft:${uuid}`

interface Draft {
  /** The chart they were made on: on another, they are no use */
  before: string
  log: Change[]
}

function draftOf(uuid: string, before: string): Change[] {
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
  /** The changes as they were made: the last of a chord or a word is what it is now */
  #log: Change[]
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
    this.#before = traced.change(NONE).text
    const { metadata, sections } = new ChordProParser().parse(this.#before)
    this.key = metadata.key as string
    this.#sections = sections.map(({ label, lines }) => ({
      // (a chart made from a sheet names every section)
      label: label as string,
      chords: lines.flatMap(line => line.segments.filter(({ chord }) => chord)).length,
    }))
    this.#log = draftOf(this.uuid, this.#before)
  }

  /** The chords and words that are not as the sheet and the chart have them */
  get changes(): SheetChanges {
    const last = [...new Map(this.#log.map(change => [idOf(change), change])).values()]
    return {
      chords: last.filter(isOfChord).filter(at => at.to !== this.#traced.textAt(at)),
      words: last.filter(isWord).filter(({ to, shown }) => to.join('/') !== shown.join('/')),
    }
  }

  /** How many there are */
  get count(): number {
    const { chords, words } = this.changes
    return chords.length + words.length
  }

  /** The song with the changes in it: the same object until there is another change */
  get shown(): ShownChords {
    this.#shown ??= this.#show()
    return this.#shown
  }

  #show(): ShownChords {
    const { changes } = this
    const { text, score, chords, bars, words } = this.#traced.change(changes)
    const changed = new Set(changes.chords.map(chordId))
    // (none where the words were not found)
    const { text: withMarks, places } = words ?? { text: '', places: [] }
    const marked = new ChordProParser().parse(withMarks).sections
    const wordsIn = (section: ChartSection | undefined): Pick<LineWord, 'parts' | 'at'>[][] =>
      (section?.lines ?? []).map(({ segments }) =>
        wordsOfLine(segments.map(({ lyrics }) => lyrics).join(''), places)
      )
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
      wordsOf: (section, line) =>
        (wordsIn(marked[section])[line] ?? []).map(word => ({
          ...word,
          sungIn: marked
            .filter(each =>
              wordsIn(each).some(own =>
                own.some(({ at }) => at.length && word.at.length && wordId(at) === wordId(word.at))
              )
            )
            .map(({ label }) => label as string),
        })),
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

  #keep(log: Change[]): void {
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

  /** Put a word in the place of another: `shown` is what is there now, on each of its notes */
  setWord({ word, shown, to }: WordChange): void {
    // (what it was at first is what the sheet's own is told by)
    const first = this.#log.filter(isWord).find(each => wordId(each.word) === wordId(word))
    this.#keep([...this.#log, { word, shown: first?.shown ?? shown, to }])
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
    return saveOnSheet(this.db, this.uuid, this.changes, choices)
  }
}
