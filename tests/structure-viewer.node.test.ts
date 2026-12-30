/** What the structure viewer shows (src/js/chart/structure-viewer.ts; docs/RECONCILE.md, "The structure viewer") */
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  codeWithTimes,
  libraryStructure,
  orderLine,
  viewerEntries,
} from '../src/js/chart/structure-viewer.ts'
import type { ChartSection } from '../src/js/data-types.ts'
import { makeFormSection } from './builders.ts'

const form = (structures: Record<string, { steps: string[]; sure?: boolean } | null> = {}) => ({
  v: 3,
  made: { chart: 'c', sheet: 's', by: 8 },
  sections: [makeFormSection('v', 'Verse 1', 0), makeFormSection('c', 'Chorus', 1)],
  unplaced: [],
  structures: { sheet: null, chart: { steps: ['v', 'c'] }, edited: null, ...structures },
  default: { structure: 'chart', by: 'code' },
  split: null,
})

describe('the structure viewer', () => {
  it('has the library’s structure for a song: the lead sheet’s or an edited one, not one suggested from the chart', () => {
    const sheet = { steps: ['sv', 'sc', 'sc'], sure: true }
    assert.deepEqual(libraryStructure(form({ sheet })), {
      steps: ['sv', 'sc', 'sc'],
      from: 'sheet',
      edited: false,
    })
    assert.deepEqual(libraryStructure(form({ sheet, edited: { steps: ['sc'] } }))?.steps, ['sc'])
    assert.equal(libraryStructure(form()), undefined)
    // (but once a person has chosen it, it is no longer a guess)
    const chosen = { ...form(), default: { structure: 'chart', by: 'person' } }
    assert.deepEqual(libraryStructure(chosen)?.steps, ['v', 'c'])
    assert.equal(libraryStructure(null), undefined)
  })

  const keyed = (sections: object[], key?: string) => ({
    sections: sections as ChartSection[],
    metadata: { key },
  })
  /** A chart with sections of these labels */
  const chart = (...labels: string[]) => keyed(labels.map(label => ({ label })))
  const sung = (steps: string[]) => ({ steps, from: 'sheet' as const, edited: false })

  it('lists what is sung, in order, with the section of the chart for each', () => {
    assert.deepEqual(
      viewerEntries(sung(['v', 'c', 'c', 'v']), form(), chart('Verse 1', ' Chorus ')),
      [
        { code: 'V1', name: 'Verse 1', times: 1, index: 0 },
        { code: 'C', name: 'Chorus', times: 2, index: 1 },
        { code: 'V1', name: 'Verse 1', times: 1, index: 0 },
      ]
    )
  })

  it('has the lead sheet’s parts by the names of the chart’s sections they are, for those are what is on the screen', () => {
    const [verse, chorus] = form().sections
    const part = { box: 0, row: 0, by: 'name', sure: true }
    const both = {
      ...form(),
      sections: [
        { ...verse, sheet: [{ ...part, id: 'sv', name: 'VERSE', part: 'v' }] },
        // (a part of the sheet that no section of the chart is)
        { ...chorus, sheet: [{ ...part, id: 'sc', name: 'REFRAIN', part: null }] },
      ],
    }
    assert.deepEqual(
      viewerEntries(sung(['sv', 'sc']), both, chart('Verse 1', 'Chorus')).map(each => [
        each.name,
        each.index,
      ]),
      [
        ['Verse 1', 0],
        ['REFRAIN', null],
      ]
    )
  })

  it('goes to no section where the chart has changed since: one renamed, or no longer there', () => {
    const places = (...labels: string[]) =>
      viewerEntries(sung(['v', 'c']), form(), chart(...labels)).map(each => each.index)
    assert.deepEqual(places('Verse 1', 'Bridge'), [0, null])
    assert.deepEqual(places('Verse 1'), [0, null])
    const unnamed = keyed([{}, { label: 'Chorus' }])
    assert.deepEqual(
      viewerEntries(sung(['v', 'c']), form(), unnamed).map(each => each.index),
      [null, 1]
    )
    const nowhere = { ...makeFormSection('v', 'Verse 1', 0) }
    nowhere.chart = nowhere.chart.map(each => ({ ...each, at: [] }))
    assert.equal(
      viewerEntries(sung(['v']), { ...form(), sections: [nowhere] }, chart('Verse 1'))[0]?.index,
      null
    )
  })

  it('lists nothing with no structure or form, or with a part the form has not: a wrong order is worse than none', () => {
    const sections = chart('Verse 1', 'Chorus')
    assert.deepEqual(viewerEntries(undefined, form(), sections), [])
    assert.deepEqual(viewerEntries(sung(['v']), null, sections), [])
    assert.deepEqual(viewerEntries(sung(['v', 'gone', 'c']), form(), sections), [])
  })

  it('says where the key changes, up or down, and a part on the lead sheet only is in the key before it', () => {
    const sections = [
      makeFormSection('v', 'Verse 1', 0),
      makeFormSection('c', 'Chorus', 1),
      makeFormSection('t', 'Tag', 2),
    ]
    const line = (key: string, steps: string[], ...keys: (string | undefined)[]) =>
      orderLine(
        viewerEntries(
          sung(steps),
          { ...form(), sections },
          keyed(
            ['Verse 1', 'Chorus', 'Gone'].map((label, i) => ({ label, key: keys[i] })),
            key
          )
        )
      )
    assert.equal(line('C', ['v', 'c', 'c', 'v'], undefined, 'D'), 'V1 ↑D C×2 ↓C V1')
    assert.equal(line('C', ['v', 'c', 't'], undefined, 'D'), 'V1 ↑D C Tag')
    assert.equal(line('C', ['v', 'c'], 'Bb', 'Bb'), '↓Bb V1 C')
    // (one key by two names is no change)
    assert.equal(line('F#', ['v', 'c'], undefined, 'Gb'), 'V1 C')
  })

  it('writes an entry as its code, with its times', () => {
    const entry = { code: 'C', name: 'Chorus', index: 1 }
    assert.equal(codeWithTimes({ ...entry, times: 1 }), 'C')
    assert.equal(codeWithTimes({ ...entry, times: 2 }), 'C×2')
  })
})
