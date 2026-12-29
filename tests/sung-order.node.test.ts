/** The order a song is drawn in where a leader edited its structure (src/js/chart/sung-order.ts; docs/RECONCILE.md) */
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { sungOrder } from '../src/js/chart/sung-order.ts'
import type { ChartSection } from '../src/js/data-types.ts'
import { makeFormSection } from './builders.ts'

const SECTIONS = [
  makeFormSection('v', 'Verse 1', 0),
  makeFormSection('c', 'Chorus', 1),
  makeFormSection('b1', 'Bridge 1', 2),
  makeFormSection('b2', 'Bridge 2', 3),
]
const form = (sections = SECTIONS) => ({
  v: 3,
  made: { chart: 'c', sheet: 's', by: 13 },
  sections,
  unplaced: [],
  structures: { sheet: null, chart: { steps: ['v', 'c', 'b1', 'b2'] }, edited: null },
  default: { structure: 'chart', by: 'code' },
  split: null,
})
const chart = (...labels: string[]) => labels.map(label => ({ label })) as ChartSection[]
const CHART = chart('Verse 1', 'Chorus', 'Bridge 1', 'Bridge 2')
const edited = (...steps: string[]) => ({ steps, from: 'sheet' as const, edited: true })

describe('the order a song is drawn in', () => {
  it('is the leader’s: B1 B2 C, and then what is not sung', () => {
    assert.deepEqual(sungOrder(edited('b1', 'b2', 'c'), form(), CHART), {
      sung: [2, 3, 1],
      notSung: [0],
    })
  })

  it('has each section once, where it is first sung, by the chart’s parts or the lead sheet’s', () => {
    const order = { sung: [1, 2], notSung: [0, 3] }
    assert.deepEqual(sungOrder(edited('c', 'b1', 'c', 'c'), form(), CHART), order)
    assert.deepEqual(sungOrder(edited('sc', 'sb1', 'sc'), form(), CHART), order)
  })

  it('keeps with a section those that go on from it', () => {
    const [verse, chorus] = SECTIONS
    const long = { ...chorus, chart: chorus.chart.map(part => ({ ...part, at: [1, 2] })) }
    assert.deepEqual(
      sungOrder(edited('c'), form([verse, long]), chart('Verse 1', 'Chorus', '~~')),
      { sung: [1, 2], notSung: [0] }
    )
  })

  it('passes over a step only the lead sheet has', () => {
    const only = {
      ...makeFormSection('t', 'Turnaround', 0),
      chart: [],
      sheet: makeFormSection('t', 'Turnaround', 0).sheet.map(part => ({ ...part, part: null })),
    }
    const sections = [...SECTIONS, only]
    assert.deepEqual(sungOrder(edited('sc', 'st'), form(sections), CHART)?.sung, [1])
    // (and nothing but such a step leaves nothing to draw: the chart as it is)
    assert.equal(sungOrder(edited('st'), form(sections), CHART), null)
  })

  it('is none, for the chart as it is written, with no structure, one not edited, or no form', () => {
    assert.equal(sungOrder(undefined, form(), CHART), null)
    assert.equal(sungOrder({ ...edited('c'), edited: false }, form(), CHART), null)
    assert.equal(sungOrder(edited('c'), null, CHART), null)
  })

  it('is none where the structure does not fit the chart, so that nothing sung goes missing', () => {
    // a step the form has not, a section renamed, one added, one gone
    assert.equal(sungOrder(edited('c', 'gone'), form(), CHART), null)
    const renamed = chart('Verse 1', 'Refrain', 'Bridge 1', 'Bridge 2')
    assert.equal(sungOrder(edited('c'), form(), renamed), null)
    assert.equal(sungOrder(edited('c'), form(), [...CHART, ...chart('Tag')]), null)
    assert.equal(sungOrder(edited('c'), form(), CHART.slice(0, 3)), null)
  })
})
