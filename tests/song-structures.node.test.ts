/** A song's structures as a person sees and changes them (src/js/song-structures.ts) */
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type { FormDocument } from '../src/js/song-form-document.ts'
import {
  chosenStructure,
  codesOf,
  defaultOf,
  formOf,
  partsFor,
  runsFor,
  runsOf,
  shortSummaryOf,
  songStructures,
  stepsOf,
  summaryOf,
  tidyRuns,
  withDefault,
  withEdited,
  withoutEdited,
} from '../src/js/song-structures.ts'
import { mayChangeSong } from '../src/js/team-roles.ts'

/** A section written once in the chart (its part's id `id`) and boxed once on the sheet (`s` + `id`) */
const section = (id: string, name: string, at: number) => ({
  id: `section-${id}`,
  kind: name.toLowerCase(),
  name,
  words: true,
  chart: [{ id, label: name, at: [at], relation: 'first' as const }],
  sheet: [
    {
      id: `s${id}`,
      box: at,
      name: name.toUpperCase(),
      row: 0,
      part: id,
      by: 'name' as const,
      sure: true,
    },
  ],
})

/** Why a sheet's structure does not stand for the chart's too: it leaves out a section of the chart */
const SHORT = { sure: false, why: ['missing-section' as const] }

const form = (overrides: Partial<FormDocument> = {}): FormDocument => ({
  v: 3,
  made: { chart: 'c', sheet: 's', by: 9 },
  sections: [section('v', 'Verse', 0), section('c', 'Chorus', 1), section('b', 'Bridge', 2)],
  unplaced: [],
  structures: {
    sheet: { steps: ['sv', 'sc', 'sv', 'sc', 'sb', 'sc', 'sc'], sure: true },
    chart: { steps: ['v', 'c', 'b'] },
    edited: null,
  },
  default: { structure: 'sheet', by: 'code' },
  split: null,
  ...overrides,
})

describe('a song’s structures', () => {
  it('are the lead sheet’s and not the chart’s, which is the default whatever the form kept as one', () => {
    const names = (of: FormDocument) =>
      songStructures(of)?.structures.map(({ name, isDefault }) => [name, isDefault])
    const { structures } = form()
    assert.deepEqual(names(form()), [['sheet', true]])
    // (not sure of a 1st ending: still the sheet's, though a form may be kept with the chart's as its default, or a person's choice)
    const sheet = { steps: ['sv'], sure: false, why: ['ending-mark' as const] }
    for (const by of ['code', 'person'] as const) {
      const kept = form({
        structures: { ...structures, sheet },
        default: { structure: 'chart', by },
      })
      assert.deepEqual(names(kept), [['sheet', true]])
      assert.equal(songStructures(kept)?.chosen, false)
    }
    // (an edited one beside it)
    assert.deepEqual(names(withEdited(form(), ['sc'], { at: 'now' })), [
      ['edited', true],
      ['sheet', false],
    ])
    // (no sheet: the chart's)
    assert.deepEqual(names(form({ structures: { ...structures, sheet: null } })), [['chart', true]])
  })

  it('are the chart’s too where the sheet’s leaves out a section, each by its own parts’ names, with the default marked', () => {
    const { structures } = form()
    const steps = ['sv', 'sc', 'sv', 'sc', 'sb', 'sc', 'sc']
    const shown = songStructures(
      form({
        structures: { ...structures, sheet: { steps, ...SHORT } },
        default: { structure: 'sheet', by: 'person' },
      })
    )
    assert.deepEqual(
      shown?.structures.map(structure => [
        structure.name,
        structure.runs.map(run => `${run.section.name}×${run.times}`).join(' '),
        structure.isDefault,
      ]),
      [
        ['sheet', 'VERSE×1 CHORUS×1 VERSE×1 CHORUS×1 BRIDGE×1 CHORUS×2', true],
        ['chart', 'Verse×1 Chorus×1 Bridge×1', false],
      ]
    )
    // (an editor of each adds its own kind of part)
    assert.deepEqual(
      shown?.structures.map(structure => structure.parts.map(part => part.id)),
      [
        ['sv', 'sc', 'sb'],
        ['v', 'c', 'b'],
      ]
    )
    assert.deepEqual(shown?.structures[1]?.parts[0], { id: 'v', name: 'Verse', kind: 'verse' })
    assert.equal(shown?.chosen, true)
  })

  it('name a chart’s part by its label, and a row of a box with words for more than one verse by its number', () => {
    const verse = {
      id: 'section-v',
      kind: 'verse',
      name: 'Verse',
      words: true,
      chart: [
        { id: 'v1', label: 'Verse 1a', at: [0], relation: 'first' as const },
        { id: 'v2', label: '', at: [2], relation: 'some-words' as const },
      ],
      sheet: [0, 1].map(row => ({
        id: `sv${row}`,
        box: 0,
        name: 'VERSE',
        row,
        part: row ? 'v2' : 'v1',
        by: 'words' as const,
        sure: true,
      })),
    }
    const kept = form({
      sections: [
        {
          ...verse,
          sheet: [
            ...verse.sheet,
            // (words for another row, and one not sure: no part a structure names)
            {
              ...(verse.sheet[0] as (typeof verse.sheet)[number]),
              id: 'alt',
              by: 'alternate' as const,
            },
            {
              ...(verse.sheet[0] as (typeof verse.sheet)[number]),
              id: 'unsure',
              row: 2,
              sure: false,
            },
            // (a box with no name: its section's)
            {
              ...(verse.sheet[0] as (typeof verse.sheet)[number]),
              id: 'unnamed',
              box: 1,
              name: '',
            },
          ],
        },
      ],
      structures: {
        sheet: { steps: ['sv0', 'sv1', 'unnamed'], ...SHORT },
        chart: { steps: ['v1', 'v2'] },
        edited: null,
      },
    })
    const [sheet, chart] = songStructures(kept)?.structures ?? []
    assert.deepEqual(
      sheet?.runs.map(run => run.section.name),
      ['VERSE 1', 'VERSE 2', 'Verse']
    )
    assert.deepEqual(
      sheet?.parts.map(part => part.id),
      ['sv0', 'sv1', 'unnamed']
    )
    // (a part with no label of its own is its section's name)
    assert.deepEqual(
      chart?.runs.map(run => run.section.name),
      ['Verse 1a', 'Verse']
    )
    assert.deepEqual(shortSummaryOf(sheet?.runs ?? []), 'V1 V2 V')
  })

  it('name a part of a chart made from the sheet as its section is, and offer no lead-in to it', () => {
    const verse = section('v', 'VERSE 2', 0)
    const [part] = verse.sheet
    assert.ok(part)
    const made = (id: string, row: number, by: 'made' | 'lead-in') => ({ ...part, id, row, by })
    const kept = form({
      sections: [
        {
          ...verse,
          sheet: [made('lead', 0, 'lead-in'), made('one', 0, 'made'), made('two', 2, 'made')],
        },
      ],
      structures: {
        sheet: { steps: ['one', 'two'], sure: true },
        chart: { steps: ['v'] },
        edited: null,
      },
    })
    const [sheet] = songStructures(kept)?.structures ?? []
    assert.deepEqual(
      sheet?.parts.map(({ id, name }) => [id, name]),
      [
        ['one', 'VERSE 2'],
        ['two', 'VERSE 2'],
      ]
    )
  })

  it('say why the sheet’s is not sure, and leave out a step naming a section the form has not', () => {
    const doubtful = form({
      structures: {
        sheet: { steps: ['sv', 'sv', 'gone', 'sc'], ...SHORT },
        chart: { steps: ['v'] },
        edited: { steps: ['c'] },
      },
      default: { structure: 'edited', by: 'person' },
    })
    const [edited, sheet, chart] = songStructures(doubtful)?.structures ?? []
    assert.equal(edited?.isDefault, true)
    assert.deepEqual(
      [sheet?.sure, sheet?.why, sheet?.runs.map(run => [run.section.id, run.times])],
      [
        false,
        ['missing-section'],
        [
          ['sv', 2],
          ['sc', 1],
        ],
      ]
    )
    assert.deepEqual([chart?.sure, chart?.why], [true, []])
    assert.equal(songStructures(doubtful)?.chosen, true)
  })

  it('open on the tab asked for, else the default’s, else the first; none with none', () => {
    const shown = songStructures(withEdited(form(), ['sc'], { at: 'now' }))?.structures ?? []
    assert.equal(chosenStructure(shown, 'sheet')?.name, 'sheet')
    assert.equal(chosenStructure(shown, 'chart')?.name, 'edited')
    assert.equal(chosenStructure(shown, null)?.name, 'edited')
    const noDefault = shown.map(structure => ({ ...structure, isDefault: false }))
    assert.equal(chosenStructure(noDefault, null)?.name, 'edited')
    assert.equal(chosenStructure([], null), undefined)
  })

  it('are none with no form, or one of a version this does not read', () => {
    for (const none of [
      undefined,
      null,
      { v: 1 },
      form({ v: 2 } as unknown as Partial<FormDocument>),
      { v: 3, structures: {} },
    ]) {
      assert.equal(songStructures(none), null)
      assert.equal(formOf(none), null)
    }
  })
})

describe('runs: a section and how many times it is sung in a row', () => {
  const v = { id: 'v', name: 'Verse' }
  const c = { id: 'c', name: 'Chorus' }

  it('are steps with a section straight after itself joined, and back', () => {
    const runs = runsOf([v, c, c, v])
    assert.deepEqual(runs, [
      { section: v, times: 1 },
      { section: c, times: 2 },
      { section: v, times: 1 },
    ])
    assert.deepEqual(stepsOf(runs), ['v', 'c', 'c', 'v'])
  })

  it('are a structure’s steps by the parts of a form, those it has not left out, and none with no form', () => {
    assert.deepEqual(
      runsFor(['v', 'c', 'c', 'gone'], form()).map(run => [run.section.name, run.times]),
      [
        ['Verse', 1],
        ['Chorus', 2],
      ]
    )
    assert.deepEqual(
      runsFor(['sv', 'sc'], form()).map(run => run.section.name),
      ['VERSE', 'CHORUS']
    )
    assert.deepEqual(runsFor(['v'], null), [])
  })

  it('offer the parts of the kind a structure’s steps are: the sheet’s for steps of the sheet, else the chart’s', () => {
    assert.deepEqual(
      partsFor(['sc', 'sv'], form()).map(part => part.id),
      ['sv', 'sc', 'sb']
    )
    assert.deepEqual(
      partsFor(['c'], form()).map(part => part.id),
      ['v', 'c', 'b']
    )
    assert.deepEqual(partsFor(['c'], null), [])
  })

  it('say where the sheet names no section, and the names are the chart’s', () => {
    const { structures } = form()
    const named = form({
      structures: { ...structures, sheet: { steps: ['sv', 'sc'], sure: true, names: 'chart' } },
    })
    const marks = (of: FormDocument) =>
      songStructures(of)?.structures.map(({ name, chartNames }) => [name, chartNames])
    assert.deepEqual(marks(named), [['sheet', true]])
    assert.deepEqual(marks(form()), [['sheet', false]])
  })

  it('call the one section of a song that has no name the whole song, and no section of a longer one', () => {
    const only = section('v', '', 0)
    const whole = form({
      sections: [only],
      structures: { sheet: { steps: ['sv'], ...SHORT }, chart: { steps: ['v'] }, edited: null },
    })
    const names = (of: FormDocument) =>
      songStructures(of)?.structures.map(each => each.runs.map(run => run.section.name))
    assert.deepEqual(names(whole), [['Whole song'], ['Whole song']])
    for (const id of ['v', 'sv']) {
      assert.deepEqual(
        runsFor([id], whole).map(run => run.section.name),
        ['Whole song']
      )
      assert.deepEqual(
        partsFor([id], whole).map(part => [part.id, part.name]),
        [[id, 'Whole song']]
      )
    }
    assert.deepEqual(names({ ...whole, sections: [only, section('c', 'Chorus', 1)] }), [[''], ['']])
  })

  it('are a short line where there is little room: each section’s code and number, the times beside it', () => {
    assert.equal(
      shortSummaryOf([
        { section: { id: 'v', name: 'Verse 1', kind: 'verse' }, times: 1 },
        { section: { id: 'p', name: 'Pre-Chorus 2a', kind: 'pre-chorus' }, times: 1 },
        { section: { id: 'c', name: 'Chorus', kind: 'chorus' }, times: 2 },
        { section: { id: 'x', name: 'Spontaneous', kind: 'other' }, times: 1 },
        { section: { id: 'y', name: '', kind: 'other' }, times: 1 },
      ]),
      'V1 P2a C×2 Sp ?'
    )
  })

  it('have a code of two letters for every kind but a verse and a chorus, the second lower case, and no two the same', () => {
    const kinds =
      'verse chorus pre-chorus post-chorus bridge intro instrumental interlude turnaround ending outro tag vamp riff coda'
    const codes = codesOf(kinds.split(' ').map(kind => ({ id: 'q', name: kind, kind })))
    assert.deepEqual(codes.slice(0, 2), ['V', 'C'])
    for (const code of codes.slice(2)) assert.match(code, /^[A-Z][a-z]$/)
    assert.equal(new Set(codes).size, 15)
  })

  it('have a code of one letter where there is a number, unless another kind with a number has that letter in this song', () => {
    /** The codes of sections of these names together, each of the kind it is named for */
    const codes = (...names: string[]) =>
      codesOf(
        names.map(name => ({ id: name, name, kind: name.toLowerCase().replace(/ \d.*$/, '') }))
      ).join(' ')
    assert.equal(codes('Verse 1', 'Bridge 1a', 'Bridge 2', 'Tag 1'), 'V1 B1a B2 T1')
    assert.equal(codes('Bridge', 'Tag'), 'Br Ta')
    assert.equal(codes('Tag 1', 'Turnaround 1', 'Bridge 1'), 'Ta1 Tn1 B1')
    assert.equal(codes('Intro 1', 'Interlude 1', 'Interlude 2'), 'In1 It1 It2')
    // (one with no number has its two letters, and is told apart by them)
    assert.equal(codes('Intro', 'Interlude 1', 'Interlude 2'), 'In I1 I2')
    // (V and C are always a verse and a chorus)
    assert.equal(codes('Verse', 'Vamp 1', 'Coda 2', 'Chorus 2'), 'V Va1 Co2 C2')
  })

  it('have the first two letters of a name that is no kind’s as its code, or the one letter it is', () => {
    const names = ['Breakdown 3', 'YORUBA', 'élan', 'A', 'b 2', '3']
    assert.deepEqual(
      names.map(name => codesOf([{ id: 'q', name, kind: 'other' }]).join()),
      ['B3', 'Yo', 'Él', 'A', 'B2', '?3']
    )
    // (a section that says no kind at all)
    assert.deepEqual(codesOf([{ id: 'q', name: 'Breakdown' }]), ['Br'])
  })

  it('are one line for a summary, the times beside a section sung more than once', () => {
    assert.equal(
      summaryOf([
        { section: v, times: 1 },
        { section: c, times: 2 },
      ]),
      'Verse · Chorus ×2'
    )
  })

  it('are joined again after a change, and one sung no times is left out', () => {
    assert.deepEqual(
      tidyRuns([
        { section: c, times: 2 },
        { section: c, times: 1 },
        { section: v, times: 0 },
      ]),
      [{ section: c, times: 3 }]
    )
  })
})

describe('changing a song’s structures', () => {
  it('chooses the default, as a person', () => {
    const edited = withEdited(form(), ['c'], { at: 'now' })
    assert.deepEqual(withDefault(edited, 'sheet').default, { structure: 'sheet', by: 'person' })
    // (the chart's is not offered beside the sheet's: the code's choice)
    assert.deepEqual(withDefault(form(), 'chart').default, { structure: 'sheet', by: 'code' })
    // (one the song has not: the code's choice)
    assert.deepEqual(withDefault(form(), 'edited').default, { structure: 'sheet', by: 'code' })
  })

  it('keeps an edited one, which is then the default, without the parts the form has not', () => {
    const edited = withEdited(form(), ['c', 'x', 'v', 'c'], {
      by: 'p1',
      at: '2026-12-21T00:00:00Z',
    })
    assert.deepEqual(edited.structures.edited, {
      steps: ['c', 'v', 'c'],
      by: 'p1',
      at: '2026-12-21T00:00:00Z',
    })
    assert.deepEqual(edited.default, { structure: 'edited', by: 'person' })
    // (none of its sections in the form: nothing changes)
    const before = form()
    assert.equal(withEdited(before, ['x'], { at: 'now' }), before)
    assert.equal(withEdited(before, [], { at: 'now' }), before)
    assert.equal(withEdited(form(), ['v'], { at: 'now' }).structures.edited?.by, undefined)
  })

  it('removes the edited one: the default is the one a person chose, or the code’s', () => {
    const edited = withEdited(form(), ['c'], { at: 'now' })
    assert.deepEqual(withoutEdited(edited).default, { structure: 'sheet', by: 'code' })
    assert.equal(withoutEdited(edited).structures.edited, null)
    const sheet = withDefault(edited, 'sheet')
    assert.deepEqual(withoutEdited(sheet).default, { structure: 'sheet', by: 'person' })
  })

  it('takes the code’s default as the edited one, else the sheet’s, and the chart’s with no sheet or one that leaves out a section', () => {
    const structures = form().structures
    assert.deepEqual(defaultOf(structures, null), { structure: 'sheet', by: 'code' })
    const unsure = { steps: ['sv'], sure: false, why: ['ending-mark' as const] }
    assert.deepEqual(defaultOf({ ...structures, sheet: unsure }, null), {
      structure: 'sheet',
      by: 'code',
    })
    const short = { ...structures, sheet: { steps: ['sv'], ...SHORT } }
    assert.deepEqual(defaultOf(short, null), { structure: 'chart', by: 'code' })
    assert.deepEqual(defaultOf(short, 'chart'), { structure: 'chart', by: 'person' })
    assert.deepEqual(defaultOf({ ...structures, sheet: null }, 'sheet'), {
      structure: 'chart',
      by: 'code',
    })
  })
})

describe('who may change a song', () => {
  it('is a writer or above, or anyone in their own space', () => {
    assert.deepEqual(
      [null, 'owner', 'admin', 'writer', 'reader'].map(role =>
        mayChangeSong(role as Parameters<typeof mayChangeSong>[0])
      ),
      [true, true, true, true, false]
    )
  })
})
