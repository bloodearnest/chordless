/**
 * The chords and words a person has changed on a song's lead sheet and not saved (docs/CHART_EDITOR.md, "Changing chords"): the song is shown with them
 * in every form, and they are kept until the tab is closed, so that no way of leaving the song loses them.
 */

import type { LineChords, LinePiece } from '../chart/line-chords.ts'
import { ChordProParser } from '../chart/parser.ts'
import type { ChartSegment, ParsedChart } from '../data-types.ts'
import type { ChordlessDB } from '../db.ts'
import type { Score } from '../score/score.ts'
import {
  type ChordAt,
  type ChordChange,
  chordId,
  isAdded,
  type SheetChanges,
  type TracedChart,
} from '../score/sheet-chords.ts'
import { type SyllableChange, type WordChange, wordsOfLine } from '../score/sheet-words.ts'
import {
  markNumber,
  marksOf,
  type SyllableAt,
  syllableId,
  unmarked,
} from '../score/syllable-marks.ts'
import { groupSegmentsIntoUnits } from '../utils/chart-line-units.ts'
import {
  type EditableSheet,
  type EditChoices,
  isEditedSheet,
  type SavedEdit,
  saveFix,
  saveOnSheet,
  sheetToEdit,
} from './edited-chart.ts'

type Change = ChordChange | WordChange
const isOfWords = (change: Change): change is WordChange => 'syllables' in change
const isOfChord = (change: Change): change is ChordChange => 'index' in change || 'start' in change

const draftKey = (uuid: string) => `chord-draft:${uuid}`

interface Draft {
  /** The chart they were made on: on another, they are no use */
  before: string
  log: Change[]
}

function draftOf(uuid: string, before: string): Change[] {
  const kept = sessionStorage.getItem(draftKey(uuid))
  const draft = kept ? (JSON.parse(kept) as Draft) : null
  if (draft?.before !== before) return []
  // (one of an app before this can have words in another form)
  return draft.log.filter(change => isOfChord(change) || isOfWords(change))
}

/** A song with the changes in it, in the sheet's own key, as it is given to a person to change */
export interface EditedSong {
  text: string
  /** The chart as it is drawn, and its sheet, whose bars it is drawn in */
  parsed: ParsedChart
  score: Score
  sections: { label: string; lines: LineChords[] }[]
}

/** A line of the chart before and after, as ChordPro */
export interface ChangedLine {
  section: string
  from: string
  to: string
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
  /** The mistakes that were put right before, which are in the song as it is */
  #fixes: Change[]
  /** The changes as they were made: the last of a chord or a word is what it is now */
  #log: Change[]
  #traced: TracedChart
  #before: string
  #shown: EditedSong | null = null

  /** Start on a variant of a library: null for one whose chords cannot be changed on a lead sheet */
  static async open(db: ChordlessDB, uuid: string): Promise<ChordSession | null> {
    const song = await db.getSong(uuid)
    const sheet = song && (await sheetToEdit(db, song))
    if (!sheet) return null
    return new ChordSession(db, sheet, {
      uuid,
      label: song.variantLabel,
      inPlace: isEditedSheet(song),
      isDefault: song.isDefault,
    })
  }

  constructor(
    db: ChordlessDB,
    { traced, fixes }: Pick<EditableSheet, 'traced' | 'fixes'>,
    song: { uuid: string; label: string; inPlace: boolean; isDefault: boolean }
  ) {
    this.db = db
    this.uuid = song.uuid
    this.label = song.label
    this.inPlace = song.inPlace
    this.isDefault = song.isDefault
    this.#traced = traced
    this.#fixes = [...fixes.chords, { syllables: fixes.words }]
    this.#before = traced.change(fixes).text
    this.key = new ChordProParser().parse(this.#before).metadata.key as string
    this.#log = draftOf(this.uuid, this.#before)
  }

  /** The chords and words that are not as the sheet and the chart first had them: what was put right before, and what is changed now */
  get changes(): SheetChanges {
    const { chords, syllables } = this.#after(this.#log)
    return { chords: [...chords.values()], words: [...syllables.values()] }
  }

  /** What is not as it first was, once these are done: chords by their place, and what is on each note */
  #after(log: Change[]) {
    const all = [...this.#fixes, ...log]
    const chords = new Map(all.filter(isOfChord).map(change => [chordId(change), change]))
    // (an added one that was taken out again is none: the sheet had none there)
    for (const [id, change] of chords)
      if (change.to === (this.#traced.textAt(change) ?? null)) chords.delete(id)
    const syllables = new Map<string, SyllableChange>()
    for (const change of all.filter(isOfWords).flatMap(each => each.syllables)) {
      const id = syllableId(change.at)
      // (what it was at first is what the sheet's own is told by)
      const { shown, wasJoined } = syllables.get(id) ?? change
      syllables.set(id, { ...change, shown, wasJoined })
    }
    for (const [id, { to, shown, isJoined, wasJoined }] of syllables)
      if (to === shown && isJoined === wasJoined) syllables.delete(id)
    return { chords, syllables }
  }

  /** How many there are now: a chord, or words that were changed together */
  get count(): number {
    const [was, now] = [this.#after([]), this.#after(this.#log)]
    const chords = [...now.chords.keys(), ...was.chords.keys()].filter(
      id => now.chords.get(id)?.to !== was.chords.get(id)?.to
    )
    const isOther = (id: string) => {
      const [before, after] = [was.syllables.get(id), now.syllables.get(id)]
      return before?.to !== after?.to || before?.isJoined !== after?.isJoined
    }
    // (each note is counted with what was last done to it)
    const last = new Map<string, WordChange>()
    for (const change of this.#log.filter(isOfWords))
      for (const { at } of change.syllables) last.set(syllableId(at), change)
    const words = [...last].filter(([id]) => isOther(id)).map(([, change]) => change)
    return new Set(chords).size + new Set(words).size
  }

  /** The song with the changes in it: the same object until there is another change */
  get shown(): EditedSong {
    this.#shown ??= this.#show()
    return this.#shown
  }

  #show(): EditedSong {
    const { text, chords, words, score } = this.#traced.change(this.changes)
    const parsed = new ChordProParser().parse(text)
    // (none where the words were not found)
    const { text: withMarks, places } = words ?? { text: '', places: [] }
    /** The chords that can be put in the chart, by where they are: those it had, that are not there now, and new ones */
    const [had, has] = [this.#traced.chords, chords].map(each => new Set(each.map(chordId))) as [
      Set<string>,
      Set<string>,
    ]
    const freeAt = (place: SyllableAt): ChordAt | undefined => {
      const at = this.#traced.chordOn(place)
      const id = chordId(at)
      // (nor one the sheet has that the chart shows nowhere)
      return !has.has(id) && (isAdded(at) || had.has(id)) ? at : undefined
    }
    const marked = new ChordProParser().parse(withMarks).sections.map(({ label, lines }) => ({
      label: label as string,
      segments: lines.map(({ segments }) => segments),
      lines: lines.map(({ segments }) =>
        wordsOfLine(segments.map(({ lyrics }) => lyrics).join(''), places)
      ),
    }))
    /** The sections that a word's notes are sung in */
    const sungIn = (at: SyllableAt[]): string[] => {
      const ids = new Set(at.map(syllableId))
      return marked
        .filter(({ lines }) =>
          lines.some(line => line.some(word => word.at.some(each => ids.has(syllableId(each)))))
        )
        .map(({ label }) => label)
    }
    let n = 0
    const sections = parsed.sections.map(({ label, lines }, section) => ({
      label: label as string,
      lines: lines.map(({ segments }, line): LineChords => {
        const units = groupSegmentsIntoUnits(segments)
        const own = marked[section]?.lines[line] ?? []
        const from = n
        return {
          units: units.map(unit =>
            unit.map(({ lyrics, chord }) => ({
              lyrics,
              chord,
              at: chord ? chords[n++] : undefined,
            }))
          ),
          places: this.#placesOf(
            marked[section]?.segments[line] ?? [],
            places,
            freeAt,
            from,
            chords
          ),
          words: own.map(word => ({ ...word, sungIn: sungIn(word.at) })),
        }
      }),
    }))
    return { text, parsed, score, sections }
  }

  /** A line of the marked chart by its syllables, with the chord on each, or where one can be: `from` is which of the chart's chords its first is */
  #placesOf(
    segments: ChartSegment[],
    marks: SyllableAt[],
    freeAt: (place: SyllableAt) => ChordAt | undefined,
    from: number,
    chords: ChordAt[]
  ): LinePiece[][] {
    let n = from
    const pieces = segments.flatMap(({ chord, lyrics }) =>
      // (what is before its first mark is on no note, or is the end of a word)
      lyrics.split(/(?=[\u{F0000}-\u{FFFFD}])/u).map((run, i): LinePiece => {
        const piece = { chord: i ? '' : chord, lyrics: unmarked(run) }
        const mark = marksOf(run)
        if (piece.chord) return { ...piece, at: chords[n++] }
        return mark ? { ...piece, free: freeAt(marks[markNumber(mark)] as SyllableAt) } : piece
      })
    )
    // (each is as it was, but that its spaces can be with the word before)
    return groupSegmentsIntoUnits(pieces, { reserveChords: false }) as LinePiece[][]
  }

  /** The lines that are not as they were, each with what it was, and is: '' for one that has gone */
  get lines(): ChangedLine[] {
    const sectionsOf = (text: string) =>
      new ChordProParser().parse(text).sections.map(({ label, lines }) => ({
        label: label as string,
        lines: lines.map(({ segments }) =>
          segments.map(({ chord, lyrics }) => (chord ? `[${chord}]${lyrics}` : lyrics)).join('')
        ),
      }))
    const now = sectionsOf(this.shown.text)
    return sectionsOf(this.#before).flatMap(({ label, lines }, i) => {
      const own = (now[i] as (typeof now)[number]).lines
      const gone = lines.filter(line => !own.includes(line))
      const come = own.filter(line => !lines.includes(line))
      // (a line of chords alone is not there at all once they are taken out)
      let taken = gone.length - come.length
      return gone.map(from => {
        const isTaken = taken > 0 && !from.replace(/\[[^\]]*\]/g, '').trim()
        if (isTaken) taken--
        return { section: label, from, to: isTaken ? '' : (come.shift() as string) }
      })
    })
  }

  /** The sections a chord is sung in, each time it is; or would be, for one that is not there yet */
  sungIn(at: ChordAt): string[] {
    const id = chordId(at)
    // (as it is with it: any chord will do)
    const { text, chords } = this.#traced.change({ chords: [{ ...at, to: 'C' }], words: [] })
    let n = 0
    return new ChordProParser().parse(text).sections.flatMap(({ label, lines }) => {
      const count = lines.flatMap(line => line.segments.filter(({ chord }) => chord)).length
      const own = chords.slice(n, n + count)
      n += count
      return own.some(each => chordId(each) === id) ? [label as string] : []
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

  /** Put words in the place of others: they are told from what is there now */
  setWords(change: WordChange): void {
    this.#keep([...this.#log, change])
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

  /** Put the song itself right */
  fix(): Promise<SavedEdit> {
    return saveFix(this.db, this.uuid, this.changes)
  }
}
