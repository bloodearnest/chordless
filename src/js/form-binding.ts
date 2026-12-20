/**
 * Which part of a song's form each part of its lead sheet is (`docs/RECONCILE.md`, "The experiment", stage 3): a proposal, made
 * once where a chart and a sheet become one song, that says how sure it is of each part, so that what it is sure of is kept with
 * no question and the rest is put to a person.
 *
 * The sheet is in boxed sections ("VERSE 1", "CHORUS 1 & 2"), and a box may have the words of more than one verse under its
 * notes, a row each. Each row of each box (a box with no words is one row) is bound, in this order:
 *
 * 1. **By its name**, read as a chart's label is (`parseLabel`): `CHORUS 1a` is the chart's `Chorus 1a`; a box that names more
 *    than one section (`VERSE 1 & 2`, `VERSE 1 - 4`, `VERSE 1, 2 & 3`) gives one to each row; a box that names one section is
 *    it in every row (a row of other words under a verse is caught below). Where the name leaves a choice (a `CHORUS` for a chart with `Chorus 1a` and `1b`, a
 *    plain `VERSE` with a verse a row under it), the words choose. A name that leads to one section is sure, unless the words are clearly another section's (an `INSTRUMENTAL`
 *    with the bridge's words under it: a box that goes on past where the sheet should have boxed the bridge). A name that
 *    leads to more than one is sure where the words say which.
 *    A name of a known kind that the chart does not have, over a box with no words but a pickup in its last bar, is a section
 *    only the sheet has (bound to none, and sure).
 * 2. **An unnamed first box**: one or two bars are a lead-in to the box after it; more, with no words, an intro (the chart's,
 *    or one only the sheet has).
 * 3. **By its words** against every section of the chart, where the name says nothing: sure where they match well, and better
 *    than any other section.
 *
 * Then, rows of other words sure of the same verse cannot both be right (the sheet matching that sent every verse back to the
 * first): both are put to a person.
 *
 * Nothing here reads or writes stored data, and the same chart and sheet always give the same bindings.
 */
import { type LabelPart, parseLabel, type ReadChart } from './chart-read.ts'
import type { Score } from './score.ts'
import { isSingerMark, isTempoMark } from './score-directions.ts'
import {
  lyricSimilarity,
  type PlayStep,
  playSteps,
  sheetSections,
  stepWords,
  verseRows,
} from './score-structure.ts'
import { type ChartForm, type FormSection, variantWords } from './song-form.ts'

export interface Binding {
  /** Index into `sheetSections` */
  box: number
  /** The row of words under the box's notes (0 for a box with one row, or none) */
  row: number
  /** The section of the form it is; null for one only the sheet has (an intro the chart does not write) */
  section: string | null
  /** Which variant of it */
  variant: number | null
  /**
   * `alternate`: a row of other words for the rows above it, marked by a footnote's "*" (How Great Thou Art's fifth row). `pickup`:
   * a row with words in the box's last bar only, the pickup into the next box's row of the same number (Way Maker's first CHORUS).
   * `within`: a section of the chart the sheet does not box, whose words are in this row of the box (Love Came Down's Tag, the end of
   * its CHORUS 1): the box stands for both, and the order sung has the box's section, not this one
   */
  by: 'name' | 'words' | 'lead-in' | 'intro' | 'alternate' | 'pickup' | 'within' | 'none'
  sure: boolean
  /** How alike its words and the section's are, 0 to 1 (0 with no words to say) */
  score: number
}

/** Words alike enough that a name leading to more than one section is told by them, or words alone say which */
export const SURE_WORDS = 0.5
/** How like a section a row's words must be to be one of its halves (a verse's words over its music twice: each half is half of it) */
export const HALF_WORDS = 0.4
/** By how much better another section's words must be to call a name in question */
export const RIVAL_BY = 0.2
/** How much of a section's words (its pairs of words) a box's row must have for the section to be within it */
export const WITHIN_WORDS = 0.6
/** By how much the best section's words must beat the next for words alone to be sure */
export const CLEAR_BY = 0.15

/** A sheet's box name read as a label: ranges (`1 - 4`) and lists (`1, 2 & 3`) are each of their numbers */
export function boxLabel(name: string) {
  const listed = name
    // (not `Chorus 1 - 4/4`: a time)
    .replace(/(\d+)\s*-\s*(\d+)(?![\d/])/g, (whole, from: string, to: string) => {
      const [a, b] = [Number(from), Number(to)]
      return b > a && b - a < 12
        ? Array.from({ length: b - a + 1 }, (_, i) => a + i).join(' & ')
        : whole
    })
    .replace(/\s*,\s*/g, ' & ')
  return parseLabel(listed)
}

/** The step that is the whole of a box, as played the first time */
const boxStep = (box: number, from: number, to: number): PlayStep => ({
  section: box,
  from,
  to,
  spans: [[from, to]],
  pass: 1,
})

export function bindSheet(chart: ReadChart, form: ChartForm, melody: Score): Binding[] {
  const boxes = sheetSections(melody)
  // (each box's first time through, before a repeat: its 1st-time bar, not its 2nd)
  const steps = playSteps(melody)
  const firstGo = (box: number): [number, number][] => {
    const at = steps.findIndex(step => step.section === box)
    const spans: [number, number][] = []
    for (const step of at < 0 ? [] : steps.slice(at)) {
      if (step.section !== box || step.pass !== 1) break
      spans.push(...step.spans.map(([a, b]): [number, number] => [a, b]))
    }
    return spans
  }
  /**
   * The times the sheet plays a box, each the runs of bars played: a time starts where the sheet comes to the box from another, or
   * a repeat takes it round again
   */
  const goesThrough = (box: number): [number, number][][] => {
    const goes: [number, number][][] = []
    let last: PlayStep | null = null
    for (const step of steps) {
      if (step.section === box) {
        if (last?.section !== box || step.pass > last.pass) goes.push([])
        goes[goes.length - 1]?.push(...step.spans.map(([a, b]): [number, number] => [a, b]))
      }
      last = step
    }
    return goes
  }
  /** The words of a row before the last bar of the box's first time through (where a pickup to what follows is) */
  const wordsBefore = (box: number, row: number) => {
    const { from, to } = boxes[box] as (typeof boxes)[number]
    const played = firstGo(box)
    const spans = played.length ? played : [[from, to] as [number, number]]
    const last = spans[spans.length - 1] as [number, number]
    if (last[1] - last[0] > 1) last[1]--
    else if (spans.length > 1) spans.pop()
    return stepWords(melody, { section: box, from, to, spans, pass: 1 }, row)
  }
  const variants = form.sections.flatMap(section =>
    section.variants.map((variant, v) => ({ section, v, words: variantWords(chart, variant) }))
  )
  type Candidate = (typeof variants)[number]
  const ranked = (candidates: Candidate[], words: string[]) =>
    candidates
      .map(each => ({ ...each, score: words.length >= 3 ? lyricSimilarity(words, each.words) : 0 }))
      .sort((a, b) => b.score - a.score)
  const ofPart = (part: LabelPart): Candidate[] => {
    if (part.kind === 'other') return []
    const kind = form.sections.filter(section => section.kind === part.kind)
    let sections = kind.filter(section => part.number === null || section.number === part.number)
    // (a number past the chart's last of its kind is that last one again: Love Came Down's CHORUS 3 and 4, its chart's Chorus 2)
    const last = Math.max(0, ...kind.map(section => section.number ?? 0))
    if (!sections.length && part.number !== null && last > 0 && part.number > last)
      sections = kind.filter(section => section.number === last)
    const ids = new Set(sections.map(section => section.id))
    return variants.filter(
      each =>
        ids.has(each.section.id) &&
        (!part.variant || each.section.variants[each.v]?.letter === part.variant)
    )
  }

  const bindings: Binding[] = []
  /** Whether a row's words are marked as alternatives, "*" before them */
  const starred = (box: { from: number; to: number }, row: number) =>
    melody.measures
      .slice(box.from, box.to)
      .some(measure =>
        measure.voices.some(voice =>
          voice.some(event => event.kind === 'note' && (event.syllables[row] ?? '').startsWith('*'))
        )
      )
  /** Whether a row has words of its own in these bars (`stepWords` gives a row with none the first row's) */
  const sings = (from: number, to: number, row: number) =>
    melody.measures
      .slice(from, to)
      .some(measure =>
        measure.voices.some(voice =>
          voice.some(event => event.kind === 'note' && !event.cue && event.syllables[row])
        )
      )
  boxes.forEach((box, index) => {
    const step = boxStep(index, box.from, box.to)
    const rows = Math.max(1, verseRows(melody, step))
    // (a tempo mark or a mark of who sings ("Men:") read as a box's name is no name: a sheet read before the reader knew them has one)
    // (nor is "CODA", a coda the sheet does not box (sheetSections), which is a section the chart writes by another name, an ending
    // or a tag: its words say which)
    const name =
      isTempoMark(box.name) || isSingerMark(box.name) || box.name === 'CODA' ? '' : box.name
    if (!name && index === 0 && boxes.length > 1) {
      if (box.to - box.from <= 2) {
        bindings.push({
          box: index,
          row: 0,
          section: null,
          variant: null,
          by: 'lead-in',
          sure: true,
          score: 0,
        })
        return
      }
      if (stepWords(melody, step, 0).length < 3) {
        const intro = form.sections.find(section => section.kind === 'intro')
        bindings.push({
          box: index,
          row: 0,
          section: intro?.id ?? null,
          variant: intro ? 0 : null,
          by: 'intro',
          sure: true,
          score: 0,
        })
        return
      }
    }
    const { parts } = boxLabel(name)
    // A box named for more sections than it has rows of words: each time it is played is the next of them, by the words of what is
    // played that time (Majesty's CHORUS 1 & 2: a repeat half way through it, so Chorus 1 is its first half, Chorus 2 all of it)
    // (not where the chart has them as one: You Are Holy's CHORUS 1 & 2 (sung together) is two counter-melodies sung at once)
    const goes = goesThrough(index)
    const each = parts.map(part => ofPart(part)[0]?.section.id)
    if (
      parts.length > rows &&
      goes.length >= parts.length &&
      each.every(Boolean) &&
      new Set(each).size === parts.length
    ) {
      parts.forEach((each, k) => {
        const played = goes[k] as [number, number][]
        const words = stepWords(
          melody,
          { section: index, from: box.from, to: box.to, spans: played, pass: 1 },
          0
        )
        const [best] = ranked(ofPart(each), words)
        bindings.push(
          best
            ? {
                box: index,
                row: k,
                section: best.section.id,
                variant: best.v,
                by: 'name',
                sure: true,
                score: best.score,
              }
            : {
                box: index,
                row: k,
                section: null,
                variant: null,
                by: 'none',
                sure: false,
                score: 0,
              }
        )
      })
      return
    }
    for (let row = 0; row < rows; row++) {
      // (a row of other words for some of the rows above it, each marked "*" as its footnote is: part of the box, not a section)
      const first = bindings.find(each => each.box === index && each.row === 0)
      if (row > 0 && first && starred(box, row)) {
        bindings.push({ ...first, row, by: 'alternate', sure: true, score: 0 })
        continue
      }
      // (a row with words in the box's last bar only is the pickup into the next box's row of that number: Way Maker's first CHORUS
      // has one row, and under its last bar "You are here" twice, into VERSE 2 & 3's two rows. Part of the box, not a section)
      if (
        row > 0 &&
        first &&
        box.to - box.from > 1 &&
        !sings(box.from, box.to - 1, row) &&
        sings(box.to - 1, box.to, row)
      ) {
        bindings.push({ ...first, row, by: 'pickup', sure: true, score: 0 })
        continue
      }
      const words = stepWords(melody, step, row)
      const part = parts.length > 1 ? parts[Math.min(row, parts.length - 1)] : parts[0]
      // (the sections earlier rows of this box are bound to: under a plain VERSE, each row is another verse)
      const taken = new Set(bindings.filter(each => each.box === index).map(each => each.section))
      const all = part ? ofPart(part) : []
      // (and where the chart has no other, the box's name is that one again: Saviour Of The World's BRIDGE, twice round)
      const others = all.filter(each => !taken.has(each.section.id))
      const named = part?.number === null && row > 0 && others.length ? others : all
      // (a later row of a box named for one section, whose words are another of its kind's better, is that one: All Heaven
      // Declares' CHORUS 1 has Chorus 2's words under it)
      if (part && parts.length === 1 && row > 0 && words.length >= 3) {
        const [other] = ranked(
          variants.filter(each => each.section.kind === part.kind && !taken.has(each.section.id)),
          words
        )
        const [own] = ranked(all, words)
        if (other && own && other.score >= SURE_WORDS && other.score > own.score) {
          bindings.push({
            box: index,
            row,
            section: other.section.id,
            variant: other.v,
            by: 'name',
            sure: true,
            score: other.score,
          })
          continue
        }
      }
      if (named.length) {
        const [best, next] = ranked(named, words) as [
          Candidate & { score: number },
          (Candidate & { score: number })?,
        ]
        const one = new Set(named.map(each => each.section.id)).size === 1
        // (a name is called in question by the words before the box's last bar: in it may be a pickup into the next section,
        // the next section's first words under an instrumental's last note)
        // (a box of one bar is all of it)
        const before = wordsBefore(index, row)
        const rival =
          before.length >= 3
            ? ranked(
                variants.filter(each => each.section !== best.section),
                before
              )[0]
            : undefined
        const mine = before.length >= 3 ? lyricSimilarity(before, best.words) : 0
        // (and not at all for a box that opens with no words under a name with none: an instrumental the sheet goes on from
        // into a section it did not box, whose words are that section's, left for a person as a section nothing binds)
        const opensSung = stepWords(melody, boxStep(index, box.from, box.from + 1), row).length > 0
        const contradicted =
          (opensSung || best.section.words) &&
          !!rival &&
          rival.score >= SURE_WORDS &&
          rival.score > mine + RIVAL_BY &&
          // (words fit the name well enough are its, if another's fit them better: Worthy Of It All's INTERLUDE 1 is its "oh"s,
          // the chart's "Singing" a pickup into it on the sheet, and Interlude 2 all "oh"s)
          mine < SURE_WORDS
        const told =
          best.score >= SURE_WORDS &&
          (!next || next.section === best.section || best.score - next.score > 0.1)
        bindings.push({
          box: index,
          row,
          section: best.section.id,
          variant: best.v,
          by: 'name',
          sure: !contradicted && (one || told),
          score: best.score,
        })
        continue
      }
      // (a known kind the chart does not have, with no words but a pickup into the next section in its last bar: a section only
      // the sheet has, as When I Survey's TURNAROUND against a chart made from its sheet)
      const before = wordsBefore(index, row)
      if (part && part.kind !== 'other' && before.length < 3) {
        bindings.push({
          box: index,
          row,
          section: null,
          variant: null,
          by: 'name',
          sure: true,
          score: 0,
        })
        continue
      }
      const [best, next] = ranked(variants, words)
      if (!best || words.length < 3) {
        bindings.push({
          box: index,
          row,
          section: null,
          variant: null,
          by: 'none',
          sure: false,
          score: 0,
        })
        continue
      }
      bindings.push({
        box: index,
        row,
        section: best.section.id,
        variant: best.v,
        by: 'words',
        sure:
          best.score >= SURE_WORDS &&
          (!next || next.section === best.section || best.score - next.score > CLEAR_BY),
        score: best.score,
      })
    }
  })

  // A lead-in is the box after it
  bindings.forEach((binding, i) => {
    const next = bindings[i + 1]
    if (binding.by === 'lead-in' && next)
      Object.assign(binding, { section: next.section, variant: next.variant })
  })

  // A section with words that no part is sure of, whose words are in a row of a box: within it (a part of the box the sheet does not
  // box: Love Came Down's Interlude 1, its VERSE 1's 1st-time bars; Great Is Your Faithfulness's bridge, its VERSE 2's coda)
  const pairs = (words: string[]) => new Set(words.slice(1).map((word, k) => `${words[k]} ${word}`))
  const rowPairs = (index: number, row: number) => {
    const box = boxes[index] as (typeof boxes)[number]
    return pairs(stepWords(melody, boxStep(index, box.from, box.to), row))
  }
  const share = (own: Set<string>, theirs: Set<string>) =>
    [...own].filter(pair => theirs.has(pair)).length / own.size
  for (const section of form.sections) {
    if (!section.words || bindings.some(each => each.sure && each.section === section.id)) continue
    // (a row bound to it by its words, not sure, with all of it in its words, is it: Love Came Down's BRIDGE 1 is its chart's
    // Interlude 2, not its Bridge; Our God He Reigns' one unnamed box, every section in it, the one its words are most like)
    const mine = bindings.find(each => {
      const own = pairs(
        variantWords(
          chart,
          section.variants[each.variant ?? 0] as (typeof section.variants)[number]
        )
      )
      return (
        !each.sure &&
        each.section === section.id &&
        own.size >= 2 &&
        share(own, rowPairs(each.box, each.row)) >= 0.9
      )
    })
    if (mine) {
      mine.sure = true
      continue
    }
    let found: Binding | null = null
    for (const [v, variant] of section.variants.entries()) {
      const own = pairs(variantWords(chart, variant))
      if (own.size < 2) continue
      for (const [index, box] of boxes.entries())
        for (
          let row = 0;
          row < Math.max(1, verseRows(melody, boxStep(index, box.from, box.to)));
          row++
        ) {
          const score = share(own, rowPairs(index, row))
          if (score >= WITHIN_WORDS && score > (found?.score ?? 0))
            found = {
              box: index,
              row,
              section: section.id,
              variant: v,
              by: 'within',
              sure: true,
              score,
            }
        }
    }
    if (found) bindings.push(found)
  }

  // Rows of other words sure of the same verse cannot both be right
  const verse = (id: string | null) =>
    form.sections.find(section => section.id === id)?.kind === 'verse'
  const wordsOf = (binding: Binding) => {
    const box = boxes[binding.box] as (typeof boxes)[number]
    return stepWords(melody, boxStep(binding.box, box.from, box.to), binding.row)
  }
  // (a lead-in is the start of the box after it, not other words; a section within a box is in other words of it)
  const sure = bindings.filter(
    binding =>
      binding.sure &&
      binding.by !== 'lead-in' &&
      binding.by !== 'within' &&
      verse(binding.section) &&
      wordsOf(binding).length >= 3
  )
  const halves = (a: Binding, b: Binding) => a.score >= HALF_WORDS && b.score >= HALF_WORDS
  // (a row of a few words beside a full one, a quarter of it or less, is words for a bar or two of it: Holy Forever's VERSE 2)
  const fragment = (a: Binding, b: Binding) => {
    const [x, y] = [wordsOf(a).length, wordsOf(b).length]
    return Math.min(x, y) * 4 <= Math.max(x, y)
  }
  // (rows of one box bound to one section, each with words much like it, are its halves: All Glory Be To Christ's verses, a verse's
  // words over its music twice, each half 0.5 to 0.7 like the whole)
  for (const a of sure)
    for (const b of sure)
      if (
        a !== b &&
        a.section === b.section &&
        !(a.box === b.box && (halves(a, b) || fragment(a, b))) &&
        lyricSimilarity(wordsOf(a), wordsOf(b)) < SURE_WORDS
      ) {
        a.sure = false
        b.sure = false
      }
  return bindings
}

/** The sections of the form that no part of the sheet is sure to be: what a person is left to place, or to leave unbound */
export function unbound(form: ChartForm, bindings: Binding[]): FormSection[] {
  const bound = new Set(bindings.filter(binding => binding.sure).map(binding => binding.section))
  return form.sections.filter(section => !bound.has(section.id))
}
