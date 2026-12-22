/** A song's structures as a person sees and changes them (src/js/song-structures.ts) */
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type { FormDocument } from '../src/js/song-form-document.ts'
import {
  chosenStructure,
  codeOf,
  defaultOf,
  formOf,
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

const section = (id: string, name: string) => ({
  id,
  kind: name.toLowerCase(),
  name,
  words: true,
  chart: [],
  sheet: [],
})

const form = (overrides: Partial<FormDocument> = {}): FormDocument => ({
  v: 2,
  made: { chart: 'c', sheet: 's', by: 5 },
  sections: [section('v', 'Verse'), section('c', 'Chorus'), section('b', 'Bridge')],
  unplaced: [],
  structures: {
    sheet: { steps: ['v', 'c', 'v', 'c', 'b', 'c', 'c'], sure: true },
    chart: { steps: ['v', 'c', 'b'] },
    edited: null,
  },
  default: { structure: 'sheet', by: 'code' },
  split: null,
  ...overrides,
})

describe('a song’s structures', () => {
  it('are the edited one, the sheet’s and the chart’s, by their sections’ names, with the default marked', () => {
    const shown = songStructures(form())
    assert.deepEqual(
      shown?.structures.map(structure => [
        structure.name,
        structure.runs.map(run => `${run.section.name}×${run.times}`).join(' '),
        structure.isDefault,
      ]),
      [
        ['sheet', 'Verse×1 Chorus×1 Verse×1 Chorus×1 Bridge×1 Chorus×2', true],
        ['chart', 'Verse×1 Chorus×1 Bridge×1', false],
      ]
    )
    assert.deepEqual(shown?.sections, [
      { id: 'v', name: 'Verse', kind: 'verse' },
      { id: 'c', name: 'Chorus', kind: 'chorus' },
      { id: 'b', name: 'Bridge', kind: 'bridge' },
    ])
    assert.equal(shown?.chosen, false)
  })

  it('say why the sheet’s is not sure, and leave out a step naming a section the form has not', () => {
    const doubtful = form({
      structures: {
        sheet: { steps: ['v', 'v', 'gone', 'c'], sure: false, why: ['ending-mark'] },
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
        ['ending-mark'],
        [
          ['v', 2],
          ['c', 1],
        ],
      ]
    )
    assert.deepEqual([chart?.sure, chart?.why], [true, []])
    assert.equal(songStructures(doubtful)?.chosen, true)
  })

  it('open on the tab asked for, else the default’s, else the first; none with none', () => {
    const shown = songStructures(form())?.structures ?? []
    assert.equal(chosenStructure(shown, 'chart')?.name, 'chart')
    assert.equal(chosenStructure(shown, 'edited')?.name, 'sheet')
    assert.equal(chosenStructure(shown, null)?.name, 'sheet')
    const noDefault = shown.map(structure => ({ ...structure, isDefault: false }))
    assert.equal(chosenStructure(noDefault, null)?.name, 'sheet')
    assert.equal(chosenStructure([], null), undefined)
  })

  it('are none with no form, or one of a version this does not read', () => {
    for (const none of [undefined, null, { v: 1 }, { v: 2 }, { v: 2, structures: {} }]) {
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

  it('are a structure’s steps by the sections of a form, those it has not left out, and none with no form', () => {
    assert.deepEqual(
      runsFor(['v', 'c', 'c', 'gone'], form()).map(run => [run.section.name, run.times]),
      [
        ['Verse', 1],
        ['Chorus', 2],
      ]
    )
    assert.deepEqual(runsFor(['v'], null), [])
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
      'V1 P2a C ×2 S ?'
    )
    assert.equal(codeOf({ id: 'q', name: 'Breakdown 3' }), 'B3')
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
    assert.deepEqual(withDefault(form(), 'chart').default, { structure: 'chart', by: 'person' })
    // (one the song has not: the code's choice)
    assert.deepEqual(withDefault(form(), 'edited').default, { structure: 'sheet', by: 'code' })
  })

  it('keeps an edited one, which is then the default, without the sections the form has not', () => {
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
    const chart = withDefault(edited, 'chart')
    assert.deepEqual(withoutEdited(chart).default, { structure: 'chart', by: 'person' })
  })

  it('takes the code’s default as the edited one, else the sheet’s where it is sure, else the chart’s', () => {
    const structures = form().structures
    assert.deepEqual(defaultOf(structures, null), { structure: 'sheet', by: 'code' })
    const unsure = { ...structures, sheet: { steps: ['v'], sure: false } }
    assert.deepEqual(defaultOf(unsure, null), { structure: 'chart', by: 'code' })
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
