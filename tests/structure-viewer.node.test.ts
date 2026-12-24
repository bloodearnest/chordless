/** What the structure viewer shows (src/js/structure-viewer.ts; docs/RECONCILE.md, "The structure viewer") */
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type { Drawing } from '../src/js/structure-drawing.ts'
import { drawnOnce, libraryStructure, viewerEntries } from '../src/js/structure-viewer.ts'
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
    assert.equal(libraryStructure(null), undefined)
  })

  it('draws each section once, with its times only where they are the same every time', () => {
    assert.deepEqual(
      drawnOnce([
        { index: 2, times: 2 },
        { index: 0, times: 1 },
        { index: 2, times: 2 },
        { index: 1, times: 1 },
        { index: 0, times: 3 },
      ]),
      [
        { index: 2, times: 2 },
        { index: 0, times: 1 },
        { index: 1, times: 1 },
      ]
    )
  })

  it('lists what is sung, in order, with the section drawn for each', () => {
    const drawing = {
      steps: ['v', 'c', 'c', 'v'],
      places: new Map([
        ['v', 0],
        ['c', 1],
      ]),
    } as Drawing
    assert.deepEqual(viewerEntries(drawing, form()), [
      { code: 'V1', name: 'Verse 1', times: 1, index: 0 },
      { code: 'C', name: 'Chorus', times: 2, index: 1 },
      { code: 'V1', name: 'Verse 1', times: 1, index: 0 },
    ])
  })
})
