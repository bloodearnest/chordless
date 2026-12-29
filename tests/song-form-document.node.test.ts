/**
 * The form of a song as it is kept with it (src/js/chart/song-form-document.ts, docs/RECONCILE.md, "Storage and sync"): its sections with
 * lasting ids, the parts of the lead sheet bound to each, the order sung, and "one song or two?". Worked out again, it keeps its ids and
 * what a person decided; it knows when it is stale.
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { sheetChart } from '../src/js/chart/sheet-chart.ts'
import {
  FORM_VERSION,
  type FormDocument,
  formDocument,
  isCurrent,
} from '../src/js/chart/song-form-document.ts'
import type { ScoreMeasure } from '../src/js/score/score.ts'
import { isUlid } from '../src/js/ulid.ts'
import { bar, melodyOf, note } from './score-build.ts'

const CHART = [
  '{title: Song}',
  '{key: G}',
  '{comment: Verse 1}',
  '[G]baco bado bafo bago',
  '{comment: Chorus}',
  '[C]caco cado cafo cago',
  '{comment: Verse 2}',
  '[G]daco dado dafo dago',
].join('\n')

/** A box of the sheet: its name and a row of words, three notes to a bar */
function box(name: string | null, words: string[]): ScoreMeasure[] {
  const notes = words.map(word => note('C', 4, { syllables: [word] }))
  const measures: ScoreMeasure[] = []
  for (let k = 0; k < Math.max(notes.length, 9); k += 3) measures.push(bar(notes.slice(k, k + 3)))
  if (name && measures[0]) measures[0] = { ...measures[0], section: name }
  return measures
}
const sheetOf = (boxes: ScoreMeasure[][]) => {
  const score = melodyOf(
    'Song',
    boxes.flat().map((measure, i) => ({ ...measure, number: i + 1 }))
  )
  return { score, musicxml: JSON.stringify(boxes.length) + boxes.map(b => b.length).join(',') }
}
/** The section a step is a part of: one of its places in the chart, or of its rows on the sheet */
const sectionOf = (form: FormDocument, id: string) =>
  form.sections.find(
    section =>
      section.chart.some(part => part.id === id) || section.sheet.some(part => part.id === id)
  )
/** The exact part a step is: the chart's label, or the sheet's box name and row */
const partOf = (form: FormDocument, id: string) => {
  for (const section of form.sections) {
    const chart = section.chart.find(part => part.id === id)
    if (chart) return chart.label
    const sheet = section.sheet.find(part => part.id === id)
    if (sheet) return `${sheet.name}:${sheet.row}`
  }
  return undefined
}
/** The structure a form uses where a setlist chooses none */
const used = (form: Awaited<ReturnType<typeof formDocument>>) =>
  (form.structures[form.default.structure] ?? form.structures.chart).steps

const VERSE1 = ['baco', 'bado', 'bafo', 'bago']
const CHORUS = ['caco', 'cado', 'cafo', 'cago']
const VERSE2 = ['daco', 'dado', 'dafo', 'dago']

test('a song with no lead sheet: its chart’s sections with ids of their own, and the order guessed', async () => {
  const form = await formDocument(CHART, null)
  assert.equal(form.v, 3)
  assert.equal(form.made.by, FORM_VERSION)
  assert.equal(form.made.sheet, null)
  assert.deepEqual(
    form.sections.map(section => [
      section.kind,
      section.name,
      section.chart.map(each => each.label),
    ]),
    [
      ['verse', 'Verse 1', ['Verse 1']],
      ['chorus', 'Chorus', ['Chorus']],
      ['verse', 'Verse 2', ['Verse 2']],
    ]
  )
  assert.ok(form.sections.every(section => isUlid(section.id)))
  assert.equal(new Set(form.sections.map(section => section.id)).size, 3)
  const name = (id: string) => sectionOf(form, id)?.name
  assert.equal(form.default.structure, 'chart')
  assert.deepEqual(used(form).map(name), ['Verse 1', 'Chorus', 'Verse 2', 'Chorus'])
  assert.equal(form.split, null)
  assert.ok(JSON.stringify(form).length < 32 * 1024)
})

test('with a lead sheet: its parts bound to the sections, and the order it plays, a lead-in part of what it leads into', async () => {
  const leadIn = [bar([note('C')])]
  const sheet = sheetOf([
    leadIn,
    box('VERSE 1', VERSE1),
    box('CHORUS', CHORUS),
    box('VERSE 2', VERSE2),
    box('CHORUS', CHORUS),
  ])
  const form = await formDocument(CHART, sheet)
  const name = (id: string) => sectionOf(form, id)?.name
  assert.deepEqual([form.default.structure, form.structures.sheet?.sure], ['sheet', true])
  assert.deepEqual(used(form).map(name), ['Verse 1', 'Chorus', 'Verse 2', 'Chorus'])
  assert.deepEqual(
    form.sections.map(section => section.sheet.map(part => [part.name, part.by, part.sure])),
    [
      [
        ['', 'lead-in', true],
        ['VERSE 1', 'name', true],
      ],
      [
        ['CHORUS', 'name', true],
        ['CHORUS', 'name', true],
      ],
      [['VERSE 2', 'name', true]],
    ]
  )
  assert.deepEqual(form.unplaced, [])
})

test('a part only the sheet has is a section of its own, and a part bound to nothing is left for a person', async () => {
  const quiet = [1, 2, 3].map(n => bar([note('C')], { number: n }))
  const turnaround = [{ ...(quiet[0] as ScoreMeasure), section: 'TURNAROUND' }, ...quiet.slice(1)]
  const sheet = sheetOf([
    box('VERSE 1', VERSE1),
    turnaround,
    box('SOLO SPOT', ['zuzo', 'zozo']),
    box('CHORUS', CHORUS),
  ])
  const form = await formDocument(CHART, sheet)
  const only = form.sections.filter(section => section.chart.length === 0)
  assert.deepEqual(
    only.map(section => [section.kind, section.name, section.sheet.length]),
    [['turnaround', 'TURNAROUND', 1]]
  )
  assert.deepEqual(
    form.unplaced.map(part => [part.name, part.sure]),
    [['SOLO SPOT', false]]
  )
  // (with a part of the sheet bound to nothing, its order is not the sheet's: the guess stands)
  assert.equal(form.default.structure, 'chart')
  // (worked out again, the part left for a person keeps its id)
  const again = await formDocument(CHART, sheet, { previous: form })
  assert.deepEqual(
    again.unplaced.map(part => part.id),
    form.unplaced.map(part => part.id)
  )
})

test('an unnamed first box with no words, where the chart has no intro, is an intro only the sheet has', async () => {
  const quiet = [1, 2, 3, 4].map(n => bar([note('C')], { number: n }))
  const form = await formDocument(CHART, sheetOf([quiet, box('VERSE 1', VERSE1)]))
  assert.deepEqual(
    form.sections
      .filter(section => section.chart.length === 0)
      .map(section => [section.kind, section.name]),
    [['intro', '']]
  )
})

test('a section repeated on the sheet is a step each time it is sung: the times count', async () => {
  const chorus = box('CHORUS', CHORUS)
  const repeated = chorus.map((measure, i) => ({
    ...measure,
    repeatStart: i === 0,
    barline: i === chorus.length - 1 ? ('repeat-end' as const) : measure.barline,
  }))
  const form = await formDocument(
    CHART,
    sheetOf([box('VERSE 1', VERSE1), repeated, box('VERSE 2', VERSE2)])
  )
  const name = (id: string) => sectionOf(form, id)?.name
  assert.deepEqual(form.structures.sheet?.steps.map(name), [
    'Verse 1',
    'Chorus',
    'Chorus',
    'Verse 2',
  ])
})

test('a section without words repeated on the sheet is one step: only the sung sections count their times', async () => {
  const chart = [
    '{title: Song}',
    '{key: G}',
    '{comment: Intro}',
    '[G] [C] [D]',
    '{comment: Verse 1}',
    '[G]baco bado bafo bago',
    '{comment: Chorus}',
    '[C]caco cado cafo cago',
  ].join('\n')
  const repeated = (measures: ScoreMeasure[]) =>
    measures.map((measure, i) => ({
      ...measure,
      repeatStart: i === 0,
      barline: i === measures.length - 1 ? ('repeat-end' as const) : measure.barline,
    }))
  const intro = repeated([bar([note('C')], { section: 'INTRO' }), bar([note('C')])])
  const form = await formDocument(
    chart,
    sheetOf([intro, box('VERSE 1', VERSE1), repeated(box('CHORUS', CHORUS))])
  )
  const name = (id: string) => sectionOf(form, id)?.name
  assert.deepEqual(form.structures.sheet?.steps.map(name), ['Intro', 'Verse 1', 'Chorus', 'Chorus'])
  // (and two boxes of it in a row, each its own part of the sheet: one step, the first)
  const instrumental = () =>
    [1, 2, 3].map(n => bar([note('C')], { number: n, section: n === 1 ? 'INTRO' : undefined }))
  const twice = await formDocument(
    chart,
    sheetOf([box('VERSE 1', VERSE1), instrumental(), instrumental(), box('CHORUS', CHORUS)])
  )
  const steps = twice.structures.sheet?.steps ?? []
  assert.deepEqual(
    steps.map(id => sectionOf(twice, id)?.name),
    ['Verse 1', 'Intro', 'Chorus']
  )
  assert.equal(partOf(twice, steps[1] as string), 'INTRO:0')
  assert.equal(sectionOf(twice, steps[1] as string)?.sheet.length, 2)
})

test('worked out again, a form keeps its sections’ and parts’ ids, a structure a person edited, and a default a person chose', async () => {
  const sheet = sheetOf([box('VERSE 1', VERSE1), box('CHORUS', CHORUS), box('VERSE 2', VERSE2)])
  const first = await formDocument(CHART, sheet)
  const again = await formDocument(CHART, sheet, { previous: first })
  const ids = (form: FormDocument) =>
    form.sections.map(section => [
      section.id,
      section.chart.map(part => part.id),
      section.sheet.map(part => part.id),
    ])
  assert.deepEqual(ids(again), ids(first))
  assert.deepEqual(again.structures, first.structures)
  // (an edited structure is kept, with the ids it names, even where the chart is changed: a part gone is left out of it; and it
  // is the default)
  const steps = [...first.structures.chart.steps].reverse()
  const theirs = {
    ...first,
    structures: {
      ...first.structures,
      edited: { steps, by: 'someone', at: '2026-12-21T00:00:00Z' },
    },
  }
  const changed = CHART.replace('{comment: Verse 2}\n[G]daco dado dafo dago', '')
  const kept = await formDocument(changed, null, { previous: theirs })
  const known = new Set(kept.sections.flatMap(section => section.chart.map(part => part.id)))
  assert.deepEqual(kept.structures.edited, {
    steps: steps.filter(id => known.has(id)),
    by: 'someone',
    at: '2026-12-21T00:00:00Z',
  })
  assert.equal(kept.structures.edited?.steps.length, steps.length - 1)
  assert.deepEqual(kept.default, { structure: 'edited', by: 'code' })
  // (a default a person chose is kept, where that structure is still offered: the chart's is not, beside the sheet's)
  const chose = { ...theirs, default: { structure: 'sheet' as const, by: 'person' as const } }
  assert.deepEqual((await formDocument(CHART, sheet, { previous: chose })).default, {
    structure: 'sheet',
    by: 'person',
  })
  const guess = { ...first, default: { structure: 'chart' as const, by: 'person' as const } }
  assert.deepEqual((await formDocument(CHART, sheet, { previous: guess })).default, {
    structure: 'sheet',
    by: 'code',
  })
  const gone = { ...first, default: { structure: 'sheet' as const, by: 'person' as const } }
  assert.deepEqual((await formDocument(CHART, null, { previous: gone })).default, {
    structure: 'chart',
    by: 'code',
  })
  // (a form of an older version keeps nothing: its structures named sections, not parts)
  const older = { ...theirs, v: 2 } as unknown as FormDocument
  const fresh = await formDocument(CHART, sheet, { previous: older })
  assert.equal(fresh.structures.edited, null)
  assert.notDeepEqual(ids(fresh), ids(first))
})

test('each step is the exact part sung: the chart’s place for the chart’s structure, the sheet’s row for the sheet’s', async () => {
  // (the chorus written twice, its second with other words: Chorus 1a and Chorus 1b, one section)
  const chart = [
    '{title: Song}',
    '{key: G}',
    '{comment: Verse 1}',
    '[G]baco bado bafo bago',
    '{comment: Chorus 1a}',
    '[C]caco cado cafo cago',
    '{comment: Verse 2}',
    '[G]daco dado dafo dago',
    '{comment: Chorus 1b}',
    '[C]keco kedo kefo kego',
  ].join('\n')
  const CHORUS_B = ['keco', 'kedo', 'kefo', 'kego']
  const form = await formDocument(
    chart,
    sheetOf([
      box('VERSE 1', VERSE1),
      box('CHORUS 1a', CHORUS),
      box('VERSE 2', VERSE2),
      box('CHORUS 1b', CHORUS_B),
    ])
  )
  const chorus = form.sections.find(section => section.name === 'Chorus 1')
  assert.deepEqual(
    chorus?.chart.map(part => [part.label, part.at]),
    [
      ['Chorus 1a', [1]],
      ['Chorus 1b', [3]],
    ]
  )
  // (each part has an id of its own, and each of the sheet's is bound to the chart's part it is)
  const parts = form.sections.flatMap(section => [...section.chart, ...section.sheet])
  assert.ok(parts.every(part => isUlid(part.id)))
  assert.equal(new Set(parts.map(part => part.id)).size, parts.length)
  assert.deepEqual(
    chorus?.sheet.map(part => [part.name, partOf(form, part.part as string)]),
    [
      ['CHORUS 1a', 'Chorus 1a'],
      ['CHORUS 1b', 'Chorus 1b'],
    ]
  )
  assert.deepEqual(
    form.structures.chart.steps.map(id => partOf(form, id)),
    ['Verse 1', 'Chorus 1a', 'Verse 2', 'Chorus 1b']
  )
  assert.deepEqual(
    form.structures.sheet?.steps.map(id => partOf(form, id)),
    ['VERSE 1:0', 'CHORUS 1a:0', 'VERSE 2:0', 'CHORUS 1b:0']
  )
})

test('a section the chart goes on with (~~) is one part, all its places', async () => {
  const chart = [
    '{title: Song}',
    '{key: G}',
    '{comment: Verse 1}',
    '[G]baco bado bafo bago',
    '{comment: ~~}',
    '[G]bico bido bifo bigo',
    '{comment: Chorus}',
    '[C]caco cado cafo cago',
  ].join('\n')
  const form = await formDocument(chart, null)
  assert.deepEqual(
    form.sections.map(section => section.chart.map(part => [part.label, part.at])),
    [[['Verse 1', [0, 1]]], [['Chorus', [2]]]]
  )
})

test('a form is current only for the chart, the sheet and the code it was worked out from', async () => {
  const sheet = sheetOf([box('VERSE 1', VERSE1)])
  const form = await formDocument(CHART, sheet)
  assert.equal(await isCurrent(form, CHART, sheet.musicxml), true)
  assert.equal(await isCurrent(form, `${CHART}\n[D]more`, sheet.musicxml), false)
  assert.equal(await isCurrent(form, CHART, null), false)
  assert.equal(await isCurrent(form, CHART, `${sheet.musicxml}!`), false)
  assert.equal(
    await isCurrent(
      { ...form, made: { ...form.made, by: FORM_VERSION - 1 } },
      CHART,
      sheet.musicxml
    ),
    false
  )
  assert.equal(await isCurrent(null, CHART, sheet.musicxml), false)
})

test('"one song or two?" is asked where the detector found a difference, the keys differ, or little of the chart is bound', async () => {
  const sheet = sheetOf([box('VERSE 1', VERSE1), box('CHORUS', CHORUS), box('VERSE 2', VERSE2)])
  assert.equal((await formDocument(CHART, sheet)).split, null)
  assert.deepEqual((await formDocument(CHART, sheet, { detection: { key: false } })).split, {
    why: 'key',
  })
  assert.deepEqual(
    (await formDocument(CHART, sheet, { detection: { key: true, sections: [{ differences: 1 }] } }))
      .split,
    { why: 'detector' }
  )
  // (a sheet of other words: none of the chart's three sections is bound)
  const other = sheetOf([
    box('PART 1', ['zuzo', 'zozo', 'zaza', 'zizi']),
    box('PART 2', ['zuzu', 'zozu', 'zazu', 'zizu']),
  ])
  assert.deepEqual((await formDocument(CHART, other)).split, { why: 'little-bound' })
  // (but not of a sheet that names none of its sections: Our God He Reigns binds little by name, and is no other song)
  const unnamed = sheetOf([
    box(null, ['zuzo', 'zozo', 'zaza', 'zizi', 'zuzu', 'zozu', 'zazu', 'zizu']),
  ])
  assert.equal((await formDocument(CHART, unnamed)).split, null)
  // (and none is asked of a song with no sheet)
  assert.equal((await formDocument(CHART, null, { detection: { key: false } })).split, null)
})

test('a sheet that names no sections has the chart’s names for them, where its words say where each is, and says so', async () => {
  const sheet = sheetOf([box(null, VERSE1), box(null, CHORUS), box(null, VERSE2)])
  const form = await formDocument(CHART, sheet)
  assert.deepEqual(form.structures.sheet, {
    steps: form.sections.map(section => section.sheet[0]?.id),
    sure: true,
    names: 'chart',
  })
  assert.deepEqual(
    used(form).map(id => partOf(form, id)),
    ['Verse 1:0', 'Chorus:0', 'Verse 2:0']
  )
  assert.deepEqual([form.default.structure, form.unplaced, form.split], ['sheet', [], null])
  // (one with names of its own has no mark)
  const named = sheetOf([box('VERSE 1', VERSE1), box('CHORUS', CHORUS), box('VERSE 2', VERSE2)])
  assert.equal(
    Object.hasOwn((await formDocument(CHART, named)).structures.sheet ?? {}, 'names'),
    false
  )
})

test('a sheet that names no sections, and sings words the chart has not, binds what it can within its box and leaves the order to the guess', async () => {
  const other = ['zuzo', 'zozo', 'zaza', 'zizi', 'zuzu', 'zozu', 'zazu', 'zizu']
  const sheet = sheetOf([box(null, [...VERSE1, ...CHORUS, ...VERSE2, ...other])])
  const form = await formDocument(CHART, sheet)
  assert.deepEqual(
    form.sections.map(
      section => section.sheet.every(part => part.sure) && section.sheet.length > 0
    ),
    [true, true, true]
  )
  assert.deepEqual([form.structures.sheet, form.unplaced, form.split], [null, [], null])
  assert.equal(form.default.structure, 'chart')
})

test('a song of one section, with no name on the sheet or in the chart, has a structure of that section', async () => {
  // (All Hail The Lamb, I Love You Lord)
  const chart = `{title: Song}\n{key: G}\n[G]${VERSE1.join(' ')}`
  const form = await formDocument(chart, sheetOf([box(null, VERSE1)]))
  const [only] = form.sections
  assert.deepEqual(form.structures.sheet, { steps: [only?.sheet[0]?.id], sure: true })
  assert.equal(form.split, null)
  // (not where the words are another song's)
  const other = await formDocument(chart, sheetOf([box(null, VERSE2)]))
  assert.equal(other.structures.sheet, null)
})

/** A box whose bars are repeated: `from` and `to` are the bars (counted from 0) the repeat signs stand at */
const repeated = (measures: ScoreMeasure[], from = 0, to = measures.length - 1) =>
  measures.map((measure, i) => ({
    ...measure,
    repeatStart: i === from,
    barline: i === to ? ('repeat-end' as const) : measure.barline,
  }))

test('a phrase repeated inside a section is one go of it; a section with a verse a row sings the next verse each go', async () => {
  // (Verse 1, its first bar repeated: one go; then the chorus)
  const phrase = await formDocument(
    CHART,
    sheetOf([repeated(box('VERSE 1', VERSE1), 0, 0), box('CHORUS', CHORUS)])
  )
  const named = (form: typeof phrase) =>
    (form.structures.sheet?.steps ?? []).map(id => sectionOf(form, id)?.name)
  assert.deepEqual(named(phrase), ['Verse 1', 'Chorus'])
  // (VERSE 1 & 2, a row each, repeated in part: the repeat is the second verse, however much of the box it plays)
  const rows = (name: string, a: string[], b: string[]) => {
    const notes = a.map((word, k) => note('C', 4, { syllables: [word, b[k] ?? ''] }))
    const measures: ScoreMeasure[] = []
    for (let k = 0; k < 9; k += 3) measures.push(bar(notes.slice(k, k + 3)))
    return [{ ...(measures[0] as ScoreMeasure), section: name }, ...measures.slice(1)]
  }
  const strophic = await formDocument(
    CHART,
    sheetOf([repeated(rows('VERSE 1 & 2', VERSE1, VERSE2), 0, 0), box('CHORUS', CHORUS)])
  )
  assert.deepEqual(named(strophic), ['Verse 1', 'Verse 2', 'Chorus'])
})

test('a hymn, one verse of music with every verse under it, is sung round once a verse, its ending once at the end', async () => {
  const chart = `${CHART}\n{comment: Verse 3}\n[G]faco fado fafo fago\n{comment: Ending}\n[G]gaco gado gafo gago`
  const VERSE3 = ['faco', 'fado', 'fafo', 'fago']
  const notes = VERSE1.map((word, k) =>
    note('C', 4, { syllables: [word, VERSE2[k] ?? '', VERSE3[k] ?? ''] })
  )
  const verses: ScoreMeasure[] = [
    bar(notes.slice(0, 3), { section: 'VERSE' }),
    bar(notes.slice(3)),
    bar([note('C')]),
  ]
  const form = await formDocument(
    chart,
    sheetOf([verses, box('CHORUS', CHORUS), box('ENDING', ['gaco', 'gado', 'gafo', 'gago'])])
  )
  assert.deepEqual(
    (form.structures.sheet?.steps ?? []).map(id => sectionOf(form, id)?.name),
    ['Verse 1', 'Chorus', 'Verse 2', 'Chorus', 'Verse 3', 'Chorus', 'Ending']
  )
  // (and with no ending, round to the last chorus)
  const plain = await formDocument(chart, sheetOf([verses, box('CHORUS', CHORUS)]))
  assert.deepEqual(
    (plain.structures.sheet?.steps ?? []).map(id => sectionOf(plain, id)?.name),
    ['Verse 1', 'Chorus', 'Verse 2', 'Chorus', 'Verse 3', 'Chorus']
  )
})

test('the sheet’s structure is sure where it sings every section with words and meets no case that changes its order', async () => {
  const name = (form: FormDocument) => (id: string) => sectionOf(form, id)?.name
  // (a section of the chart with words the sheet never sings: not sure, and the chart's is the default)
  const short = await formDocument(CHART, sheetOf([box('VERSE 1', VERSE1), box('CHORUS', CHORUS)]))
  assert.deepEqual(short.structures.sheet?.why, ['missing-section'])
  assert.equal(short.structures.sheet?.sure, false)
  assert.deepEqual(short.default, { structure: 'chart', by: 'code' })
  assert.deepEqual(short.structures.chart.steps.map(name(short)), [
    'Verse 1',
    'Chorus',
    'Verse 2',
    'Chorus',
  ])
  // (a box repeated from its start, its long 1st ending in it, counted once (Way Maker's bridge): the order is right, and the number of
  // times is for a person to change; sure)
  const ending = (label: string, end = false) =>
    bar([note('C')], {
      ending: { label, start: true, stop: true, closed: false },
      ...(end ? { barline: 'repeat-end' as const } : {}),
    })
  const chorus = box('CHORUS', CHORUS)
  const longFirst = [
    { ...(chorus[0] as ScoreMeasure), repeatStart: true },
    ...chorus.slice(1),
    ending('1'),
    ending('1'),
    ending('1', true),
    ending('2'),
  ]
  const repeat = await formDocument(
    CHART,
    sheetOf([box('VERSE 1', VERSE1), longFirst, box('VERSE 2', VERSE2), box('CHORUS', CHORUS)])
  )
  assert.equal(repeat.structures.sheet?.sure, true)
  // (a 1st ending marked on its first bar only, more bars before its repeat sign: Hungry)
  const marked = [
    { ...(chorus[0] as ScoreMeasure), repeatStart: true },
    ...chorus.slice(1),
    ending('1'),
    bar([note('C')]),
    bar([note('C')], { barline: 'repeat-end' }),
    ending('2'),
  ]
  const mark = await formDocument(
    CHART,
    sheetOf([box('VERSE 1', VERSE1), marked, box('VERSE 2', VERSE2), box('CHORUS', CHORUS)])
  )
  assert.ok(mark.structures.sheet?.why?.includes('ending-mark'))
})

test('a D.S. that lands on a box’s last bar, its pickup into the next, is no go of that box', async () => {
  // (God Is Able: its segno is on its VERSE's last bar, the pickup into the chorus)
  const verse = box('VERSE 1', VERSE1)
  const withSegno = [
    ...verse.slice(0, -1),
    {
      ...(verse.at(-1) as ScoreMeasure),
      directions: [{ kind: 'segno' as const, al: null, time: null, text: '' }],
    },
  ]
  const chorus = box('CHORUS', CHORUS)
  const withDs = [
    ...chorus.slice(0, -1),
    {
      ...(chorus.at(-1) as ScoreMeasure),
      directions: [{ kind: 'da-segno' as const, al: null, time: null, text: 'D.S.' }],
    },
  ]
  const form = await formDocument(CHART, sheetOf([withSegno, withDs, box('VERSE 2', VERSE2)]))
  const name = (id: string) => sectionOf(form, id)?.name
  // (the chorus again after the D.S., and no verse)
  assert.deepEqual(form.structures.sheet?.steps.map(name), [
    'Verse 1',
    'Chorus',
    'Chorus',
    'Verse 2',
  ])
})

test('a section within a box the structure sings is sung: the sheet’s structure is sure without it as a step', async () => {
  // (Love Came Down's Tag, the end of its CHORUS 1)
  const chart = [
    '{title: Song}',
    '{key: G}',
    '{comment: Verse 1}',
    '[G]baco bado bafo bago',
    '{comment: Chorus}',
    '[C]caco cado cafo cago',
    '{comment: Tag}',
    '[G]taco tado tafo tago',
  ].join('\n')
  const form = await formDocument(
    chart,
    sheetOf([box('VERSE 1', VERSE1), box('CHORUS', [...CHORUS, 'taco', 'tado', 'tafo', 'tago'])])
  )
  assert.deepEqual(form.structures.sheet?.sure, true)
  assert.deepEqual(form.default, { structure: 'sheet', by: 'code' })
})

test('a box named for two sections is the first the first time the sheet comes to it, the second each time after', async () => {
  // (God Is Able's INTRO / TURNAROUND: its intro, then its turnaround, gone back to by a D.C. after the chorus)
  const chart = [
    '{title: Song}',
    '{key: G}',
    '{comment: Intro}',
    '[G] [C] [D]',
    '{comment: Verse 1}',
    '[G]baco bado bafo bago',
    '{comment: Chorus}',
    '[C]caco cado cafo cago',
    '{comment: Turnaround}',
    '[G] [C] [D]',
    '{comment: Verse 2}',
    '[G]daco dado dafo dago',
  ].join('\n')
  // (with a second row of words, the pickup into the verse, in its last bar: so it is not one section a time it is played)
  const quiet = [
    bar([note('C')], { section: 'INTRO / TURNAROUND' }),
    bar([note('C', 4, { syllables: ['', 'baco'] })]),
  ]
  const chorus = box('CHORUS', CHORUS)
  const withDc = [
    ...chorus.slice(0, -1),
    {
      ...(chorus.at(-1) as ScoreMeasure),
      directions: [{ kind: 'da-capo' as const, al: null, time: null, text: 'D.C.' }],
    },
  ]
  const form = await formDocument(chart, sheetOf([quiet, box('VERSE 1', VERSE1), withDc]))
  const name = (id: string) => sectionOf(form, id)?.name
  assert.deepEqual(form.structures.sheet?.steps.map(name), [
    'Intro',
    'Verse 1',
    'Chorus',
    'Turnaround',
    'Verse 1',
    'Chorus',
  ])
  // (the box sung as its second name is a part of its own: that row, by that name, bound to the chart's turnaround)
  const [intro, , , turnaround] = form.structures.sheet?.steps ?? []
  assert.deepEqual(
    [intro, turnaround].map(id => partOf(form, id as string)),
    ['INTRO / TURNAROUND:0', 'TURNAROUND:0']
  )
  const own = sectionOf(form, turnaround as string)?.sheet.find(part => part.id === turnaround)
  assert.equal(partOf(form, own?.part as string), 'Turnaround')
  // (a second name with a number is that section; one the chart does not have leaves the section the box is bound to)
  const named = async (boxName: string, second: string) => {
    const quietly = [{ ...(quiet[0] as ScoreMeasure), section: boxName }, ...quiet.slice(1)]
    const theirs = chart.replace('{comment: Turnaround}', `{comment: ${second}}`)
    const it = await formDocument(theirs, sheetOf([quietly, box('VERSE 1', VERSE1), withDc]))
    return it.structures.sheet?.steps.map(id => sectionOf(it, id)?.name)
  }
  assert.equal((await named('INTRO / INSTRUMENTAL 2', 'Instrumental 2'))?.[3], 'Instrumental 2')
  assert.equal((await named('INTRO / TAG', 'Instrumental'))?.[3], 'Intro')
})

/** A box with a row of words for each verse */
const verses = (name: string, ...rows: string[][]): ScoreMeasure[] => {
  const measures = box(name, rows[0] as string[])
  return measures.map((measure, k) => ({
    ...measure,
    voices: measure.voices.map(events =>
      events.map((event, i) =>
        event.kind === 'note'
          ? { ...event, syllables: rows.map(row => row[k * 3 + i] ?? '') }
          : event
      )
    ),
  }))
}
const steps = (form: FormDocument) => form.structures.sheet?.steps.map(id => partOf(form, id))
const without = (text: string, label: string) =>
  text
    .split('\n\n')
    .filter(section => !section.includes(`{comment: ${label}}`))
    .join('\n\n')

test('a chart made from the lead sheet: each section is the part it was made from, by its own name', async () => {
  const sheet = sheetOf([verses('VERSE', VERSE1, VERSE2), box('CHORUS', CHORUS)])
  const text = sheetChart(sheet.score, null, { key: 'C' })
  const form = await formDocument(text, sheet)
  const parts = form.sections.flatMap(section => section.sheet)
  assert.ok(parts.every(part => part.by === 'made' && part.sure && part.part))
  // (each part's name is that of the section it was made from)
  const labels = new Map(form.sections.flatMap(s => s.chart).map(part => [part.id, part.label]))
  assert.deepEqual(
    parts.map(part => part.name),
    parts.map(part => labels.get(part.part as string))
  )
  assert.deepEqual([form.default.structure, form.structures.sheet?.sure], ['sheet', true])
  assert.deepEqual(steps(form), ['VERSE 1:0', 'CHORUS:0', 'VERSE 2:1', 'CHORUS:0'])
})

test('a section taken out of a chart made from the lead sheet is taken out of its structure', async () => {
  const sheet = sheetOf([
    box('VERSE', VERSE1),
    box('BRIDGE', ['faco', 'fado', 'fafo', 'fago']),
    box('CHORUS', CHORUS),
  ])
  const text = without(sheetChart(sheet.score, null, { key: 'C' }), 'BRIDGE')
  const form = await formDocument(text, sheet)
  assert.deepEqual(steps(form), ['VERSE:0', 'CHORUS:0'])
})

test('a verse taken out from between two others leaves the box to be sung with those that are left', async () => {
  const third = ['jaco', 'jado', 'jafo', 'jago']
  const [first, ...rest] = verses('VERSE', VERSE1, VERSE2, third)
  const last = rest.pop() as ScoreMeasure
  const sheet = sheetOf([
    [
      { ...(first as ScoreMeasure), repeatStart: true },
      ...rest,
      { ...last, barline: 'repeat-end' },
    ],
    box('CHORUS', CHORUS),
  ])
  const text = without(sheetChart(sheet.score, null, { key: 'C' }), 'VERSE 2')
  const form = await formDocument(text, sheet)
  assert.deepEqual(steps(form), ['VERSE 1:0', 'VERSE 3:2', 'CHORUS:0'])
})

test('two instrumentals in a row are both in the structure of a chart made from the lead sheet, as it has a section for each', async () => {
  const played = () => [0, 1].map(() => bar([note('C')], { chords: [{ start: 0, text: 'C' }] }))
  const named = (name: string) =>
    played().map((measure, k) => (k ? measure : { ...measure, section: name }))
  const sheet = sheetOf([
    box('VERSE', VERSE1),
    named('INSTRUMENTAL'),
    named('INSTRUMENTAL'),
    box('CHORUS', CHORUS),
  ])
  const form = await formDocument(sheetChart(sheet.score, null, { key: 'C' }), sheet)
  assert.equal(form.structures.sheet?.steps.length, 4)
  assert.equal(new Set(form.structures.sheet?.steps).size, 4)
})
